// Dạ Khúc: lưu bản soạn trong máy, nút quay về app. (Thêm vào bản Groove Scribe của Dạ Khúc.)
(function () {
  var KEY = 'dakhuc:soan:last';
  var BLANK = '?TimeSig=4/4&Div=16&Tempo=80&Measures=2' +
    '&H=|----------------|----------------|&S=|----------------|----------------|&K=|----------------|----------------|' +
    '&T1=|----------------|----------------|&T4=|----------------|----------------|';
  if (!location.search || location.search.length < 5) {
    var saved = null; try { saved = localStorage.getItem(KEY); } catch (e) {}
    location.replace(location.pathname + (saved || BLANK));
    return;
  }
  var last = '';
  setInterval(function () {
    if (location.search !== last) { last = location.search; try { localStorage.setItem(KEY, last); } catch (e) {} }
  }, 1500);
  window.addEventListener('DOMContentLoaded', function () {
    var a = document.createElement('a');
    a.href = '../index.html#library'; a.className = 'dk-back'; a.textContent = '‹ Dạ Khúc';
    document.body.appendChild(a);
    var n = document.createElement('button');
    n.className = 'dk-new'; n.textContent = 'Bài mới';
    n.onclick = function () { if (confirm('Xoá bản đang soạn và bắt đầu bài mới?')) { try { localStorage.removeItem(KEY); } catch (e) {} location.replace(location.pathname + BLANK); } };
    document.body.appendChild(n);
  });
})();
