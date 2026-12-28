// Orders the floating board banners: newest first.
// Works in the browser (window.orderBanners, window.trackShown) and in Node (module.exports).
(function () {
  // banners: [{ key, created, html }]. Returns a new list, newest first. Equal times keep their input order.
  function orderBanners(banners) {
    return (banners || [])
      .map(function (b, i) { return { b: b, i: i }; })
      .sort(function (x, y) { return (y.b.created - x.b.created) || (x.i - y.i); })
      .map(function (x) { return x.b; });
  }

  // Remembers when each banner was first shown. Keys still shown keep their time,
  // new keys get now, and keys no longer shown are dropped.
  function trackShown(prev, keys, now) {
    var out = {};
    (keys || []).forEach(function (k) {
      out[k] = prev && Object.prototype.hasOwnProperty.call(prev, k) ? prev[k] : now;
    });
    return out;
  }

  if (typeof window !== 'undefined') { window.orderBanners = orderBanners; window.trackShown = trackShown; }
  if (typeof module !== 'undefined' && module.exports) module.exports = { orderBanners: orderBanners, trackShown: trackShown };
})();
