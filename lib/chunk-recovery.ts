// Inline, dependency-free recovery runs even when the Next runtime cannot load.
export const chunkRecoveryScript = `
(function(){
  var key = '_isa_reload';
  function showNotice() {
    function show() {
      var notice = document.getElementById('isa-recovery');
      if (notice) notice.hidden = false;
    }
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', show, {once:true});
    else show();
  }
  function recover() {
    var url = new URL(location.href);
    if (!navigator.onLine || url.searchParams.has(key)) { showNotice(); return; }
    url.searchParams.set(key, String(Date.now()));
    location.replace(url.href);
  }
  window.addEventListener('error', function(event) {
    var el = event.target;
    if (el && (el.tagName === 'SCRIPT' || (el.tagName === 'LINK' && el.rel === 'stylesheet'))) {
      try {
        var asset = new URL(el.src || el.href, location.href);
        if (asset.origin === location.origin && asset.pathname.indexOf('/_next/static/') === 0) recover();
      } catch (_) {}
    } else if (/ChunkLoadError|Loading (CSS )?chunk [^ ]+ failed/i.test(event.message || '')) recover();
  }, true);
  window.addEventListener('unhandledrejection', function(event) {
    var reason = event.reason;
    if (reason && /ChunkLoadError|Loading (CSS )?chunk [^ ]+ failed/i.test(String(reason.name || '') + ' ' + String(reason.message || reason))) recover();
  });
})();
`;
