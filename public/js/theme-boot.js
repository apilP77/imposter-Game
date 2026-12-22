// Runs before the page is drawn, so a chosen theme never flashes the wrong colours first.
(function () {
  try {
    var t = localStorage.getItem('impostor-theme');
    if (t === 'light' || t === 'dark') {
      document.documentElement.dataset.theme = t;
      var m = document.querySelector('meta[name="color-scheme"]');
      if (m) m.setAttribute('content', t);
    }
  } catch (e) {
    /* storage blocked: follow the phone */
  }
})();
