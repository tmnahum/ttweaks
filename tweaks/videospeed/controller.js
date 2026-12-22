// Use VSC's player, speed arbitration and site handlers directly in the
// isolated content script. Only per-site choices use the page's own storage.
{
  const { VSC } = window;
  const { stateManager, siteHandlerManager, logger } = VSC;
  VSC.inIframe = VSC.DomUtils.inIframe;

  function seekEnd(media) {
    const ranges = media.seekable;
    const last = ranges.length - 1;
    if (last < 0) return;
    // Leave a little playable media ahead of the seek, even on a live stream.
    const target = Math.max(ranges.start(last), ranges.end(last) - 0.1);
    if (Number.isFinite(target) && target > media.currentTime) media.currentTime = target;
  }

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
    runAction(action, value, event) {
      // One shortcut toggles the saved state once, even with multiple
      // players or while a speed change is temporarily showing the badge.
      if (action === "display") {
        if (!event?.repeat) this.config.toggleVisibility();
        return;
      }
      super.runAction(action, value, event);
    }

    flashController(controller, duration = 650) {
      super.flashController(controller, duration);
    }

    executeAction(action, value, media, event, options) {
      if (action === "seekEnd") {
        if (!event?.repeat) seekEnd(media);
      } else if (isFrameAction(action)) {
        media.vsc.frames?.step(action === "nextFrame" ? 1 : -1, event, this.config.settings.exclusiveKeys);
      } else {
        super.executeAction(action, value, media, event, options);
      }
    }
  }

  class Controller extends VSC.VideoController {
    arrangeControls(shadow) {
      const controls = shadow.querySelector("#controls");
      controls.querySelector('[data-action="faster"]').after(controls.querySelector('[data-action="rewind"]'));

      const video = this.video;
      const end = document.createElement("button");
      end.dataset.action = "seekEnd";
      end.title = "Seek to end (live edge on streams)";
      end.setAttribute("aria-label", end.title);
      end.textContent = "▶│";
      end.addEventListener("touchstart", event => event.stopPropagation());
      end.addEventListener("click", event => {
        event.stopPropagation();
        seekEnd(video);
      });
      controls.querySelector('[data-action="advance"]').after(end);

      if (!video.requestPictureInPicture) return;

      shadow.querySelector(".draggable").style.marginRight = "0";
      const button = document.createElement("button");
      button.dataset.action = "pip";
      button.title = "Toggle Picture-in-Picture";
      button.setAttribute("aria-label", button.title);
      // Use the same line box and padding as the text buttons.
      button.style.position = "relative";
      button.style.marginRight = "0.8em";
      button.textContent = "\u00a0\u00a0";
      const icon = document.createElement("span");
      icon.style.cssText = `position:absolute; inset:0; margin:auto; width:1em; height:0.7em; border:0.1em solid currentColor;
        border-radius:0.15em; background:linear-gradient(currentColor,currentColor) right 0.1em bottom 0.1em / 50% 50% no-repeat`;
      button.append(icon);
      controls.prepend(button);

      button.addEventListener("touchstart", event => event.stopPropagation());
      button.addEventListener("click", async event => {
        event.stopPropagation();
        try {
          if (video.getRootNode().pictureInPictureElement === video) {
            await document.exitPictureInPicture();
          } else {
            video.disablePictureInPicture = false;
            await video.requestPictureInPicture();
          }
          button.title = "Toggle Picture-in-Picture";
        } catch {
          button.title = "Picture-in-Picture unavailable for this video";
        }
      });
    }

    initializeControls() {
      // A document's styles do not cross into a player's shadow root.
      this.root = this.video.getRootNode();
      this.config.addStyles(this.root);
      const wrapper = super.initializeControls();
      this.arrangeControls(wrapper.shadowRoot);
      return wrapper;
    }

    updateVisibility() {
      // VSC's explicit "hide" blocks flashes. Use its resting hidden
      // class instead, and pin visible players through site autohide.
      if (this.config.settings.startHidden) this.div.classList.add("vsc-hidden");
      else super.updateVisibility();
      if (this.div.classList.contains("vsc-hidden")) delete this.div.dataset.vscVisibility;
      else this.div.dataset.vscVisibility = "show";
    }

    updateAppearance() {
      const { controllerOpacity, controllerButtonSize } = this.config.settings;
      const shadow = this.div.shadowRoot;
      // The shadow stylesheet otherwise pins flashes to the initial opacity.
      shadow.querySelector("#controller").style.setProperty("opacity", controllerOpacity, "important");
      const controls = shadow.querySelector("#controls");
      controls.style.fontSize = controls.style.lineHeight =
        this.speedIndicator.style.fontSize = controllerButtonSize + "px";
    }

    setupEventHandlers() {
      super.setupEventHandlers();
      this.updateVisibility();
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

  function start({ initialSpeed, ...settings }, previousPlayers) {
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
        playbackMemory.speed = lastSpeed;
      },
      toggleVisibility() {
        setHidden(!settings.startHidden);
        playbackMemory.hidden = settings.startHidden;
      }
    };
    logger.setVerbosity(settings.logLevel);
    siteHandlerManager.initialize(document);
    const events = new Shortcuts(config);
    const actions = new Actions(config, events);
    events.actionHandler = actions;
    events.setupEventListeners(document);

    const media = new VSC.MediaElementObserver(config, siteHandlerManager);
    const mutations = new VSC.VideoMutationObserver(config, attach, detach, media, scan);
    const waiting = new Set();
    let initialized = false;
    let stopped = false;
    let scanning = false;
    let rescan = false;

    function setHidden(hidden) {
      if (settings.startHidden === hidden) return;
      settings.startHidden = hidden;
      for (const { controller } of stateManager.controllers.values()) {
        clearTimeout(controller.div.flashTimer);
        controller.div.flashTimer = undefined;
        controller.div.classList.remove("vsc-show");
        controller.updateVisibility();
      }
    }

    function refreshVisibility() {
      if (initialized) setHidden(playbackMemory.hidden);
    }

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
        // Leave site storage untouched on pages without playable media.
        if (!initialized) {
          settings.lastSpeed = initialSpeed ?? playbackMemory.speed;
          settings.startHidden = playbackMemory.hidden;
          initialized = true;
        }
        const controller = new Controller(element, element.parentNode, config, actions, media.shouldStartHidden(element));
        if (previousPlayers?.delete(element) && settings.startHidden) actions.flashController(controller.div);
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
      refreshVisibility,
      // Keep the existing controllers, including their markers, positions,
      // speed history and pending frame steps, when editing preferences.
      update({ initialSpeed, startHidden, ...next }) {
        const appearance = ["controllerOpacity", "controllerButtonSize"]
          .some(name => settings[name] !== next[name]);
        const audioChanged = next.audioBoolean !== settings.audioBoolean;
        const cssChanged = next.customCSS !== settings.customCSS;
        Object.assign(settings, next);
        refreshVisibility();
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
        for (const { controller } of stateManager.controllers.values()) {
          if (appearance) controller.updateAppearance();
          if (settings.startHidden) actions.flashController(controller.div);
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
      }
    };
  }

  let session;
  function configure(profile) {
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
    // A site speed edit rebuilds existing controllers. Acknowledge the
    // edit on those players only, keeping ordinary page loads silent.
    const previousPlayers = session && resolved ? new WeakSet(stateManager.getControlledElements()) : null;
    session?.stop();
    session = resolved ? start(resolved, previousPlayers) : null;
  }

  if (document instanceof HTMLDocument) {
    playbackMemory.observe(configure, () => session?.refreshVisibility()).catch(console.error);
  }
}
