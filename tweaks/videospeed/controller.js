// Use VSC's player, speed arbitration and site handlers directly in the
// isolated content script. No settings or storage bridge is exposed to pages.
{
  const { VSC } = window;
  const { runtime } = globalThis.browser ?? chrome;
  const { stateManager, siteHandlerManager, logger } = VSC;
  VSC.inIframe = VSC.DomUtils.inIframe;

  class Shortcuts extends VSC.EventManager {
    isTypingContext(target) {
      return super.isTypingContext(target) || target.closest?.('select, [role="textbox"], [role="searchbox"]');
    }

    findMatchingBinding(event) {
      const binding = super.findMatchingBinding(event);
      if (isFrameAction(binding?.action)) {
        // VSC normally ignores Shift on plain bindings. Keep < and > available
        // for native speed controls, including with exclusive shortcuts on.
        if (event.defaultPrevented || (event.shiftKey && !binding.modifiers)) return;
        if (!binding.modifiers && nativeFrameKey(event)) return;
        if (!stateManager.getControlledElements().some(media => media.vsc?.frames)) return;
      }
      return binding;
    }
  }

  class Actions extends VSC.ActionHandler {
    executeAction(action, value, media, event, options) {
      if (isFrameAction(action)) {
        media.vsc.frames?.step(action === "nextFrame" ? 1 : -1, event, this.config.settings.exclusiveKeys);
      } else {
        super.executeAction(action, value, media, event, options);
      }
    }
  }

  class Controller extends VSC.VideoController {
    initializeControls() {
      // A document's styles do not cross into a player's shadow root.
      this.root = this.video.getRootNode();
      this.config.addStyles(this.root);
      return super.initializeControls();
    }

    updateAppearance() {
      const { startHidden, controllerOpacity, controllerButtonSize } = this.config.settings;
      this.div.classList.toggle("vsc-hidden", startHidden);
      this.updateVisibility();
      const shadow = this.div.shadowRoot;
      shadow.querySelector("#controller").style.opacity = controllerOpacity;
      const controls = shadow.querySelector("#controls");
      controls.style.fontSize = controls.style.lineHeight =
        this.speedIndicator.style.fontSize = controllerButtonSize + "px";
    }

    setupEventHandlers() {
      super.setupEventHandlers();
      if (this.video.tagName === "VIDEO") this.frames = new VideoFrameStepper(this.video);
    }

    remove() {
      this.frames?.destroy();
      if (this.root) this.config.removeStyles(this.root);
      this.root = null;
      this.video.classList.remove("vcs-dragging");
      super.remove();
    }
  }

  // The selector is VSC's existing convention for scoping a rule to a site.
  // Resolve it once instead of matching the root's style on every DOM change.
  function forSite(css) {
    const hostname = location.hostname.replace(/^www\./, "");
    return css.replace(/:root\[style\*='--vsc-domain:\s*"([^"]+)"'\]([^{]*)\{([^}]*)\}/g,
      (_, domain, selector, body) => domain === hostname ? selector.trim() + " {" + body + "}" : "");
  }

  function start({ initialSpeed, ...preferences }, remembered) {
    const settings = {
      ...preferences,
      lastSpeed: initialSpeed ?? (preferences.rememberSpeed ? VSC.normalizeSpeed(remembered) : null)
    };
    const styles = new CSSStyleSheet();
    const roots = new WeakMap();
    const updateStyles = () => styles.replaceSync(forSite(VSC.controllerCSS + "\n" + settings.customCSS));
    const config = {
      settings,
      addStyles(root) {
        const count = roots.get(root) ?? 0;
        if (!count) {
          if (!styles.cssRules.length) updateStyles();
          root.adoptedStyleSheets = [...root.adoptedStyleSheets, styles];
        }
        roots.set(root, count + 1);
      },
      removeStyles(root) {
        const count = roots.get(root) - 1;
        roots.set(root, count);
        if (!count) root.adoptedStyleSheets = root.adoptedStyleSheets.filter(sheet => sheet !== styles);
      },
      getKeyBinding(action) {
        return settings.keyBindings.find(item => item.action === action)?.value ?? false;
      },
      persistAuthority(lastSpeed) {
        settings.lastSpeed = lastSpeed;
        if (settings.rememberSpeed) videoSpeed.save({ lastSpeed }).catch(console.error);
      }
    };
    logger.setVerbosity(settings.logLevel);
    siteHandlerManager.initialize(document);
    const events = new Shortcuts(config);
    const actions = new Actions(config, events);
    events.actionHandler = actions;
    events.setupEventListeners(document);

    function onMessage(message, sender, respond) {
      if (message?.type !== "videospeed" || !Number.isFinite(message.value)) return;
      if (!stateManager.getControlledElements().length) return;
      actions.runAction(message.relative ? "ADJUST_SPEED" : "SET_SPEED", message.value);
      respond(true);
    }
    runtime.onMessage.addListener(onMessage);

    const media = new VSC.MediaElementObserver(config, siteHandlerManager);
    const mutations = new VSC.VideoMutationObserver(config, attach, detach, media, scan);
    const waiting = new Set();
    let stopped = false;
    let scanning = false;
    let rescan = false;

    function onLoaded(event) {
      waiting.delete(event.target);
      attach(event.target);
    }

    function attach(element) {
      // Each frame has its own controller and site rules.
      if (stopped || !element.isConnected || element.ownerDocument !== document || element.vsc ||
          !media.isValidMediaElement(element)) return;
      if (element.readyState < HTMLMediaElement.HAVE_CURRENT_DATA) {
        waiting.add(element);
        element.addEventListener("loadeddata", onLoaded, { once: true });
        return;
      }
      if (waiting.delete(element)) element.removeEventListener("loadeddata", onLoaded);
      try {
        new Controller(element, element.parentNode, config, actions, media.shouldStartHidden(element));
      } catch (error) {
        detach(element);
        logger.error("Unable to attach controller: " + error.message);
      }
    }

    function detach(element) {
      if (waiting.delete(element)) element.removeEventListener("loadeddata", onLoaded);
      element.vsc?.remove();
    }

    // Scan open shadow trees in short batches, including late upgrades of
    // custom elements. Coalesce repeated requests while a walk is in progress.
    function scan() {
      if (stopped) return;
      rescan = true;
      if (scanning) return;
      scanning = true;
      // Don't return the content script's promise to the page scheduler.
      // Firefox's isolated world prevents it from reading promise.then.
      const walk = async () => {
        while (!stopped && rescan) {
          rescan = false;
          await media.scanDeep(document, {
            onMedia: attach,
            onShadowRoot: root => mutations.observeShadowRoot(root),
            onCustomElement: node => mutations.awaitDefinition(node)
          }, () => !stopped);
        }
      };
      VSC.DomUtils.runInBackground(() => {
        walk().catch(console.error).finally(() => { scanning = false; });
      }).catch(console.error);
    }

    const idle = requestIdleCallback(() => {
      if (stopped) return;
      mutations.start(document);
      media.scanForMediaLight(document).forEach(attach);
      scan();
    });

    return {
      siteSpeed: initialSpeed,
      // Keep the existing controllers, including their markers, positions,
      // speed history and pending frame steps, when editing preferences.
      update({ initialSpeed, ...next }) {
        const appearance = ["startHidden", "controllerOpacity", "controllerButtonSize"]
          .some(name => settings[name] !== next[name]);
        const audioChanged = next.audioBoolean !== settings.audioBoolean;
        const cssChanged = next.customCSS !== settings.customCSS;
        Object.assign(settings, next);
        logger.setVerbosity(settings.logLevel);
        if (cssChanged) updateStyles();
        if (audioChanged) {
          if (settings.audioBoolean) scan();
          else {
            for (const element of waiting) if (element.tagName === "AUDIO") detach(element);
            for (const { controller } of stateManager.controllers.values()) {
              if (controller.video.tagName === "AUDIO") controller.remove();
            }
          }
        }
        if (appearance) {
          for (const { controller } of stateManager.controllers.values()) controller.updateAppearance();
        }
      },
      stop() {
        stopped = true;
        cancelIdleCallback(idle);
        mutations.stop();
        for (const element of waiting) detach(element);
        for (const { controller } of stateManager.controllers.values()) controller.remove();
        events.cleanup();
        siteHandlerManager.cleanup();
        runtime.onMessage.removeListener(onMessage);
      }
    };
  }

  let session, previous;
  function configure(stored) {
    const { lastSpeed, ...profile } = stored;
    // Only read a remembered speed when starting a session. A write from
    // another player or tab must not change this tab's speed or markers.
    const signature = JSON.stringify(profile);
    if (signature === previous) return;
    previous = signature;
    const ancestors = Array.from(location.ancestorOrigins ?? []);
    if (!ancestors.length && window !== window.top && document.referrer) {
      ancestors.push(new URL(document.referrer).origin);
    }
    const href = location.protocol === "about:" ? ancestors[0] : location.href;
    const resolved = href && VSC.resolveRuntimeSettings({ ...profile, lastSpeed: null }, href, ancestors);
    if (session && resolved && session.siteSpeed === resolved.initialSpeed) {
      session.update(resolved);
      return;
    }
    session?.stop();
    session = resolved ? start(resolved, lastSpeed) : null;
  }

  if (document instanceof HTMLDocument) videoSpeed.observe(configure).catch(console.error);
}
