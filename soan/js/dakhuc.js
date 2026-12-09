// Dạ Khúc: lưu bản soạn trong máy, nút quay về app. (Thêm vào bản Groove Scribe của Dạ Khúc.)
// 12-09: mở từ một bài trống trong app: ?dk=<id>&Title=&Tempo=&Sec=<tên>|<ô đầu>|<ô cuối>;...
// → mỗi đoạn của bài là một trang soạn riêng (Groove Scribe vẽ lại cả trang mỗi lần chạm: 32 ô ≈ 1,3 s/chạm, 132 ô không dùng được),
// đoạn dài quá 16 ô được chia đôi. Thanh đoạn ở trên để chuyển; mỗi đoạn lưu riêng (dakhuc:soan:<id>:<ô đầu>);
// "Chép từ" lấy nốt của một đoạn cùng số ô (điệp khúc lặp lại). Tab nhớ bài đang soạn qua sessionStorage.
(function () {
  var MAXSEC = 16;
  var ss = { get: function (k) { try { return sessionStorage.getItem(k); } catch (e) { return null; } }, set: function (k, v) { try { sessionStorage.setItem(k, v); } catch (e) {} } };
  var ls = { get: function (k) { try { return localStorage.getItem(k); } catch (e) { return null; } }, set: function (k, v) { try { localStorage.setItem(k, v); } catch (e) {} }, del: function (k) { try { localStorage.removeItem(k); } catch (e) {} } };
  var q = new URLSearchParams(location.search);

  function blank(o) {
    var n = Math.max(1, Math.min(200, parseInt(o.measures, 10) || 2));
    var bar = '|' + new Array(n + 1).join('----------------|');
    var s = '?TimeSig=4/4&Div=16';
    if (o.title) s += '&Title=' + encodeURIComponent(o.title);
    if (o.comments) s += '&Comments=' + encodeURIComponent(o.comments);
    s += '&Tempo=' + (parseInt(o.tempo, 10) || 80) + '&Measures=' + n;
    return s + '&H=' + bar + '&S=' + bar + '&K=' + bar + '&T1=' + bar + '&T4=' + bar;
  }

  // --- piece context (opened from a piece in the app) ---
  var ctx = null;
  if (q.get('dk')) {
    var secs = [];
    (q.get('Sec') || '').split(';').forEach(function (s) {
      var p = s.split('|'); var a = parseInt(p[1], 10), b = parseInt(p[2], 10);
      if (!p[0] || !(a > 0) || !(b >= a)) return;
      // chunks of 16 bars, the rest last (24 → 16 + 8: phrase lengths stay whole)
      var parts = Math.ceil((b - a + 1) / MAXSEC);
      for (var i = 0; i < parts; i++) secs.push([p[0] + (parts > 1 ? ' (' + (i + 1) + '/' + parts + ')' : ''), a + i * MAXSEC, Math.min(b, a + (i + 1) * MAXSEC - 1)]);
    });
    if (!secs.length) secs.push(['Cả bài', 1, Math.max(1, parseInt(q.get('Measures'), 10) || 2)]);
    ctx = { id: q.get('dk'), title: q.get('Title') || q.get('dk'), tempo: q.get('Tempo') || '80', secs: secs };
    ss.set('dakhuc:soan:ctx', JSON.stringify(ctx));
  } else {
    try { ctx = JSON.parse(ss.get('dakhuc:soan:ctx') || 'null'); } catch (e) { ctx = null; }
  }

  var cur = null, KEY = 'dakhuc:soan:last', BLANK = blank({ measures: 2 });
  if (ctx) {
    var want = parseInt(ls.get('dakhuc:soan:' + ctx.id + ':cur'), 10);
    cur = ctx.secs.filter(function (s) { return s[1] === want; })[0] || ctx.secs[0];
    KEY = 'dakhuc:soan:' + ctx.id + ':' + cur[1];
    BLANK = presetFor(cur);
  }
  function presetFor(s) {
    return blank({ measures: s[2] - s[1] + 1, tempo: ctx.tempo, title: ctx.title + ' · ' + s[0], comments: 'Ô ' + s[1] + '–' + s[2] + ' của bài (ô 1 ở đây = ô ' + s[1] + ')' });
  }
  function go(s) { ls.set('dakhuc:soan:' + ctx.id + ':cur', String(s[1])); location.replace(location.pathname + (ls.get('dakhuc:soan:' + ctx.id + ':' + s[1]) || presetFor(s))); }

  if (q.get('dk')) { go(cur); return; }
  if (!location.search || location.search.length < 5) {
    location.replace(location.pathname + (ls.get(KEY) || BLANK));
    return;
  }
  var last = '';
  setInterval(function () {
    if (location.search !== last) { last = location.search; ls.set(KEY, last); }
  }, 1000);

  window.addEventListener('DOMContentLoaded', function () {
    var a = document.createElement('a');
    a.href = '../index.html#library'; a.className = 'dk-back'; a.textContent = '‹ Dạ Khúc';
    document.body.appendChild(a);
    var n = document.createElement('button');
    n.className = 'dk-new'; n.textContent = ctx ? 'Xoá đoạn này' : 'Bài mới';
    n.onclick = function () {
      if (confirm(ctx ? 'Xoá hết nốt đã soạn của đoạn "' + cur[0] + '"?' : 'Xoá bản đang soạn và bắt đầu bài mới?')) {
        ls.del(KEY); location.replace(location.pathname + BLANK);
      }
    };
    document.body.appendChild(n);
    if (!ctx) return;
    document.body.classList.add('dk-has-secs');
    var bar = document.createElement('nav'); bar.className = 'dk-secs';
    ctx.secs.forEach(function (s) {
      var b = document.createElement('button');
      var done = !!ls.get('dakhuc:soan:' + ctx.id + ':' + s[1]) && /[^-|]/.test(((ls.get('dakhuc:soan:' + ctx.id + ':' + s[1]) || '').match(/[?&](H|S|K|T1|T4)=[^&]*/g) || []).join('').replace(/[?&](H|S|K|T1|T4)=/g, ''));
      b.className = 'dk-sec' + (s === cur ? ' on' : '') + (done ? ' done' : '');
      b.innerHTML = '<b></b><small></small>'; b.firstChild.textContent = s[0]; b.lastChild.textContent = s[1] + '–' + s[2];
      b.onclick = function () { if (s !== cur) { ls.set(KEY, location.search); go(s); } };
      bar.appendChild(b);
    });
    var same = ctx.secs.filter(function (s) { return s !== cur && s[2] - s[1] === cur[2] - cur[1] && ls.get('dakhuc:soan:' + ctx.id + ':' + s[1]); });
    if (same.length) {
      var sel = document.createElement('select'); sel.className = 'dk-copy';
      sel.innerHTML = '<option value="">Chép nốt từ…</option>';
      same.forEach(function (s) { var o = document.createElement('option'); o.value = String(s[1]); o.textContent = s[0] + ' (' + s[1] + '–' + s[2] + ')'; sel.appendChild(o); });
      sel.onchange = function () {
        var src = ctx.secs.filter(function (s) { return String(s[1]) === sel.value; })[0]; if (!src) return;
        if (!confirm('Thay nốt của "' + cur[0] + '" bằng nốt của "' + src[0] + '"?')) { sel.value = ''; return; }
        var from = new URLSearchParams(ls.get('dakhuc:soan:' + ctx.id + ':' + src[1]));
        from.set('Title', ctx.title + ' · ' + cur[0]); from.set('Comments', 'Ô ' + cur[1] + '–' + cur[2] + ' của bài (ô 1 ở đây = ô ' + cur[1] + ')');
        var s2 = '?' + from.toString(); ls.set(KEY, s2); location.replace(location.pathname + s2);
      };
      bar.appendChild(sel);
    }
    document.body.appendChild(bar);
  });
})();
