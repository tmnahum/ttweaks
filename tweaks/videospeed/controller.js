// Use VSC's player, speed arbitration and site handlers directly in the
// isolated content script. Only per-site choices use the page's own storage.
{
  const { VSC } = window;
  const { stateManager, siteHandlerManager, logger } = VSC;
  VSC.inIframe = VSC.DomUtils.inIframe;

  const speedActions = ["slower", "faster", "reset", "fast"];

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
      if (videoContent.youtube && event?.type === "keydown" && (speedActions.includes(action) || action === "seekEnd")) {
        const videos = stateManager.getControlledElements().filter(media => !media.classList.contains("vsc-cancelled"));
        if (videos.length > 1) {
          const active = videoContent.activePlayer(videos);
          if (active) this.executeAction(action, value, active, event);
          return;
        }
      }
      super.runAction(action, value, event);
    }

    flashController(controller, duration = 650) {
      super.flashController(controller, duration);
    }

    executeAction(action, value, media, event, options) {
      if (action === "seekEnd") {
        if (!event?.repeat) media.vsc.seekEnd();
      } else if (isFrameAction(action)) {
        media.vsc.frames?.step(action === "nextFrame" ? 1 : -1, event, this.config.settings.exclusiveKeys);
      } else {
        // Relative speed commands must start from the user's chosen rate.
        if (speedActions.includes(action)) {
          media.vsc.stopCatchUp?.();
          if (videoContent.youtube) media.vsc.refreshContent();
        }
        super.executeAction(action, value, media, event, options);
      }
    }
  }

  class Controller extends VSC.VideoController {
    get speedType() {
      return this.config.settings.youtubeSpeedByType ? this.contentType : "video";
    }

    initializeSpeed() {
      this.contentType = videoContent.typeOf(this.video);
      this.config.loadSpeed(this.speedType);
      super.initializeSpeed();
    }

    refreshContent(restore = false) {
      const type = videoContent.typeOf(this.video);
      const changed = type !== this.contentType;
      if (changed) {
        this.resetBuffer();
        this.contentType = type;
      }
      if (restore || (changed && this.config.settings.youtubeSpeedByType)) {
        // A reused player must not carry a held rate, a suppressed speed
        // correction or the reset shortcut's previous value across types.
        this.stopCatchUp?.();
        this.speedBeforeReset = null;
        this.arbitration.release(this.video);
        this.config.loadSpeed(this.speedType);
        if (this.video.readyState >= HTMLMediaElement.HAVE_METADATA) this.applyLifecycleSpeed("loadedmetadata");
      }
      if (changed || restore) this.updateContentControls();
      this.watchBuffer();
    }

    updateContentControls() {
      if (this.config.settings.youtubeSpeedByType) {
        this.speedIndicator.title = "YouTube · " + videoContent.labels[this.speedType];
      } else this.speedIndicator.removeAttribute("title");
      const live = this.contentType === "live";
      const disabled = !live && this.config.settings.liveOnlyButton;
      const title = live ? "Catch up live" : disabled ? "Catch up (livestreams only)" : "Seek to end";
      if (this.pipButton) this.pipButton.style.display = this.config.settings.showPip ? "" : "none";
      const button = this.endButton;
      button.disabled = disabled;
      button.style.opacity = disabled ? "0.4" : "";
      button.style.cursor = disabled ? "default" : "";
      button.title = title;
      button.setAttribute("aria-label", title);
    }

    seekEnd(fromButton = false) {
      const video = this.video;
      this.refreshContent();
      if (this.contentType === "live") {
        if (video.paused || video.seeking || video.readyState < HTMLMediaElement.HAVE_FUTURE_DATA) return;
        const goLive = videoContent.liveButton(video);
        if (goLive) goLive.click();
        else this.catchUp();
        return;
      }
      if (fromButton && this.endButton.disabled) return;

      const ranges = video.seekable;
      const last = ranges.length - 1;
      if (last < 0) return;
      const target = Math.max(ranges.start(last), ranges.end(last) - 0.1);
      if (Number.isFinite(target) && target > video.currentTime) video.currentTime = target;
    }

    catchUp() {
      // Twitch and Kick expose a synthetic seekable end. Even seeking
      // inside the buffer can flush it, so consume the excess in place.
      const video = this.video;
      const original = video.playbackRate;
      const rate = 4;
      // Allow for the chosen speed after the burst. Even at slower speeds
      // keep enough to play through the next delivery at normal speed.
      const baseline = Math.max(1, original);
      if (this.stopCatchUp || original >= rate || document.hidden) return;
      this.watchBuffer();
      const buffer = this.liveBuffer;
      let waitUntil = performance.now() / 1000 + 6;
      let retried = false;
      let started, start, timer, waiting = false;
      const setRate = speed => {
        // Keep this temporary rate out of preferences and player speed menus.
        this.actionHandler.writeRate(video, speed, { suppressEchoPropagation: true });
        this.actionHandler.syncIndicator(video, speed);
      };
      const stop = () => {
        clearTimeout(timer);
        this.stopCatchUp = null;
        if (started !== undefined && video.playbackRate === rate) setRate(original);
      };
      const burstTime = (ahead, now) => 1000 * buffer.available(ahead, now, baseline) / (rate - baseline);
      const check = () => {
        const now = performance.now() / 1000;
        const ahead = buffer.sample(video, now);
        const overdue = buffer.expected !== null && now >= buffer.expected;
        if (started === undefined) {
          if (video.playbackRate !== original || now > waitUntil) return stop();
          // On startup or after a late delivery, wait for fresh data.
          if (buffer.expected === null || overdue) {
            timer = setTimeout(check, 40);
            return;
          }
          if (burstTime(ahead, now) < 20) return stop();
          started = now;
          start = video.currentTime;
          setRate(rate);
          this.actionHandler.flashController(this.div);
        }

        // Chromium can briefly drop readyState on a rate change even with
        // plenty buffered. Require two low samples before treating it as a stall.
        const starved = video.readyState < HTMLMediaElement.HAVE_FUTURE_DATA;
        if (video.playbackRate !== rate || (waiting && starved)) return stop();
        waiting = starved;
        // Account for frames already queued at 4× even if the clock lags.
        const queued = Math.max(0, start + rate * (now - started) - video.currentTime);
        const remaining = burstTime(ahead - queued, now);
        if (remaining < 5) {
          // A slightly late multi-second chunk can end a burst several
          // seconds early. Give it one chance to arrive at normal speed.
          if (!overdue || retried || starved || ahead - queued <= 1) return stop();
          retried = true;
          waitUntil = now + 0.5;
          started = undefined;
          setRate(original);
          timer = setTimeout(check, 40);
          return;
        }
        timer = setTimeout(check, Math.min(10, remaining));
      };
      this.stopCatchUp = stop;
      check();
    }

    arrangeControls(shadow) {
      const controls = shadow.querySelector("#controls");
      controls.querySelector('[data-action="faster"]').after(controls.querySelector('[data-action="rewind"]'));
      shadow.querySelector(".draggable").style.marginRight = "0";

      const video = this.video;
      const addButton = (action, title, onClick) => {
        const button = document.createElement("button");
        button.dataset.action = action;
        button.title = title;
        button.setAttribute("aria-label", title);
        // Use the same line box and padding as the text buttons.
        button.style.position = "relative";
        button.textContent = "\u00a0\u00a0";
        button.addEventListener("touchstart", event => event.stopPropagation());
        button.addEventListener("click", event => {
          event.stopPropagation();
          onClick();
        });
        controls.prepend(button);
        return button;
      };

      const end = addButton("seekEnd", "Catch up live", () => this.seekEnd(true));
      this.endButton = end;
      end.style.marginRight = "0.8em";
      const arrows = document.createElementNS("http://www.w3.org/2000/svg", "svg");
      arrows.setAttribute("viewBox", "0 0 18 12");
      arrows.style.cssText = "position:absolute; inset:0; margin:auto; width:1.1em; height:0.8em";
      const path = document.createElementNS(arrows.namespaceURI, "path");
      path.setAttribute("d", "M1 1L8 6L1 11Z M10 1L17 6L10 11Z");
      path.style.cssText = "fill:currentColor; stroke:currentColor; stroke-linejoin:round";
      arrows.append(path);
      end.append(arrows);

      if (!video.requestPictureInPicture) return this.updateContentControls();

      const button = addButton("pip", "Toggle Picture-in-Picture", async () => {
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
      const icon = document.createElement("span");
      icon.style.cssText = `position:absolute; inset:0; margin:auto; width:1em; height:0.7em; border:0.1em solid currentColor;
        border-radius:0.15em; background:linear-gradient(currentColor,currentColor) right 0.1em bottom 0.1em / 50% 50% no-repeat`;
      button.append(icon);
      this.pipButton = button;
      this.updateContentControls();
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

      const video = this.video;
      this.liveBuffer = new LiveBuffer();
      this.bufferListeners = new AbortController();
      const options = { signal: this.bufferListeners.signal };
      this.watchBuffer = () => {
        const playing = !document.hidden && !video.paused && !video.seeking && !video.ended;
        if (playing && this.contentType === "live") {
          if (this.bufferTimer !== undefined) return;
          // timeupdate can be 250 ms apart, too coarse for short live chunks.
          const sample = () => {
            if (!this.stopCatchUp) this.liveBuffer.sample(video, performance.now() / 1000);
          };
          sample();
          this.bufferTimer = setInterval(sample, 40);
        } else {
          this.resetBuffer();
        }
      };
      this.resetBuffer = () => {
        this.stopCatchUp?.();
        clearInterval(this.bufferTimer);
        this.bufferTimer = undefined;
        this.liveBuffer.reset();
      };
      videoContent.observe(video, event =>
        this.refreshContent(event?.type === "loadedmetadata" && this.config.settings.youtubeSpeedByType), options);
      video.addEventListener("seeked", this.watchBuffer, options);
      for (const type of ["pause", "ended", "seeking", "emptied"]) {
        video.addEventListener(type, this.resetBuffer, options);
      }
      // Background tabs can throttle a short timer to a second or more.
      document.addEventListener("visibilitychange", this.watchBuffer, options);
      this.watchBuffer();
    }

    remove() {
      this.bufferListeners?.abort();
      this.resetBuffer?.();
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
    const styles = new TweakStyleSheet();
    const roots = new WeakMap();
    const speeds = new Map();
    const updateStyles = () => styles.replaceSync(forSite(VSC.controllerCSS + "\n" + settings.customCSS));
    const config = {
      settings,
      addStyles(root) {
        const count = roots.get(root) ?? 0;
        if (!count) {
          if (!styles.length) updateStyles();
          styles.attach(root);
        }
        roots.set(root, count + 1);
      },
      removeStyles(root) {
        const count = roots.get(root) - 1;
        roots.set(root, count);
        if (!count) styles.detach(root);
      },
      getKeyBinding(action) {
        return settings.keyBindings.find(item => item.action === action)?.value ?? false;
      },
      loadSpeed(type) {
        // Pick up another tab's choice when a new video or type loads,
        // leaving playback in progress and site rule overrides alone.
        if (speeds.has(type) && (!settings.youtubeSpeedByType || initialSpeed != null)) return;
        // YouTube can keep the previous video's rate when reusing a player.
        const fallback = settings.youtubeSpeedByType ? 1 : null;
        speeds.set(type, initialSpeed ?? playbackMemory.speedFor(type) ?? fallback);
      },
      speedFor(video) {
        return speeds.get(video?.vsc?.speedType ?? "video");
      },
      persistAuthority(lastSpeed, video) {
        const type = video.vsc.speedType;
        speeds.set(type, lastSpeed);
        playbackMemory.saveSpeed(type, lastSpeed);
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
        const typesChanged = next.youtubeSpeedByType !== settings.youtubeSpeedByType ||
          (next.youtubeSpeedByType && next.siteRevision !== settings.siteRevision);
        if (typesChanged) speeds.clear();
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
          if (typesChanged) controller.refreshContent(true);
          else controller.updateContentControls();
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
    if (resolved) {
      resolved.youtubeSpeedByType = videoContent.youtube && profile.youtubeSpeedByType &&
        profile.rememberSpeed && profile.speedScope === "site";
      resolved.liveOnlyButton = profile.liveOnlyButton;
      resolved.showPip = profile.showPip;
      resolved.siteRevision = profile.siteRevision;
    }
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
