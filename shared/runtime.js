ttweaks.register = function (id, start) {
  let cleanup;
  this.observe(id, ({ enabled, ...options }) => {
    cleanup?.();
    cleanup = enabled ? start(options) : undefined;
  }).catch(console.error);
};
