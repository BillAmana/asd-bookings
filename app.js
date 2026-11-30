(function () {
  'use strict';

  /* ---------- Δεδομένα (αίθουσες και κρατήσεις επίδειξης) ---------- */
  var OPEN = 8, CLOSE = 22;

  var ROOMS = [
    { id: 1, name: 'Αίθουσα Α1', floor: 'Ισόγειο', capacity: 4, equipment: ['Πρίζες σε κάθε θέση', 'Ήσυχη ζώνη'] },
    { id: 2, name: 'Αίθουσα Α2', floor: 'Ισόγειο', capacity: 2, equipment: ['Πρίζες', 'Φωτισμός γραφείου'] },
    { id: 3, name: 'Αίθουσα Β1', floor: '1ος όροφος', capacity: 6, equipment: ['Πίνακας', 'Προτζέκτορας', 'Πρίζες'] },
    { id: 4, name: 'Αίθουσα Β2', floor: '1ος όροφος', capacity: 4, equipment: ['Πίνακας', 'Πρίζες'] },
    { id: 5, name: 'Αίθουσα Γ1', floor: '2ος όροφος', capacity: 6, equipment: ['Οθόνη', 'Πρίζες', 'Ήσυχη ζώνη'] },
    { id: 6, name: 'Αίθουσα Γ2', floor: '2ος όροφος', capacity: 6, equipment: ['Πρίζες σε κάθε θέση', 'Πίνακας', 'Προτζέκτορας'] },
  ];

  // Υπάρχουσες κρατήσεις (ψεύτικες). Ισχύουν σε μέρες όπου (ημέρα του μήνα + αίθουσα) είναι άρτιο.
  var BASE = [
    { room: 1, start: 10, end: 13 }, { room: 2, start: 8, end: 11 },
    { room: 2, start: 14, end: 16 }, { room: 3, start: 12, end: 15 },
    { room: 3, start: 18, end: 21 }, { room: 4, start: 9, end: 12 },
    { room: 4, start: 16, end: 20 }, { room: 5, start: 11, end: 14 },
    { room: 5, start: 15, end: 18 }, { room: 1, start: 17, end: 20 }
  ];

  /* ---------- Βοηθητικά ---------- */
  function $(id) { return document.getElementById(id); }
  function pad(n) { return (n < 10 ? '0' : '') + n; }
  function hh(h) { return pad(h) + ':00'; }
  function timeRange(s, d) { return hh(s) + '–' + hh(s + d); }

  function todayStr() {
    var d = new Date();
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate());
  }
  function parseDate(s) {
    var p = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s || '');
    if (!p) { return null; }
    var d = new Date(+p[1], +p[2] - 1, +p[3]);
    return d.getMonth() === +p[2] - 1 ? d : null;
  }
  function longDate(s) {
    return parseDate(s).toLocaleDateString('el-GR', { weekday: 'long', day: 'numeric', month: 'long' });
  }
  function roomById(id) {
    for (var i = 0; i < ROOMS.length; i++) { if (ROOMS[i].id === id) { return ROOMS[i]; } }
    return null;
  }
  function hoursText(n) { return n + (n === 1 ? ' ώρα' : ' ώρες'); }

  function loadSession() {
    try { return JSON.parse(sessionStorage.getItem('kratiseis') || '[]'); } catch (e) { return []; }
  }
  function saveSession(list) {
    try { sessionStorage.setItem('kratiseis', JSON.stringify(list)); } catch (e) { /* αγνοείται */ }
  }

  function isFree(roomId, date, start, end) {
    var day = parseDate(date).getDate();
    var all = BASE.filter(function (b) { return (day + b.room) % 2 === 0; });
    loadSession().forEach(function (b) { if (b.date === date) { all.push(b); } });
    return !all.some(function (b) { return b.room === roomId && start < b.end && end > b.start; });
  }
  function fitting(people) {
    return ROOMS.filter(function (r) { return !people || r.capacity >= people; });
  }
  function freeRooms(free, start, dur, people) {
    return fitting(people).filter(function (r) { return free(r.id, start, start + dur); });
  }

  /* ---------- Επικοινωνία με τον server ---------- */
  var demo = false; // γίνεται true όταν δεν υπάρχει server

  // Επιστρέφει { status, data }. data === null σημαίνει ότι η απάντηση δεν ήταν JSON.
  // Αποτυγχάνει (reject) αν δεν έρθει καθόλου απάντηση μέσα σε 8 δευτερόλεπτα.
  function request(url, options) {
    var ctrl = new AbortController();
    var timer = setTimeout(function () { ctrl.abort(); }, 8000);
    options = options || {};
    options.signal = ctrl.signal;
    return fetch(url, options).then(function (res) {
      return res.json().catch(function () { return null; }).then(function (data) {
        clearTimeout(timer);
        return { status: res.status, data: data };
      });
    }, function (e) {
      clearTimeout(timer);
      throw e;
    });
  }

  function startDemo() {
    demo = true;
    $('demo-notice').textContent = 'Λειτουργία επίδειξης: ο server δεν απαντά. Η διαθεσιμότητα είναι ενδεικτική και οι κρατήσεις δεν αποθηκεύονται σε server.';
  }

  // Η περιοχή δημιουργείται άδεια από την αρχή, ώστε ο αναγνώστης οθόνης να ανακοινώσει το κείμενο.
  function initDemoNotice() {
    var p = document.createElement('p');
    p.id = 'demo-notice';
    p.setAttribute('role', 'status');
    var main = document.querySelector('main') || document.body;
    main.insertBefore(p, main.firstChild);
  }

  // Ελεύθερες αίθουσες για μία ώρα: { id: true/false }
  function fetchHour(date, hour) {
    var url = 'api/rooms?date=' + encodeURIComponent(date) + '&time=' + encodeURIComponent(hh(hour));
    return request(url).then(function (res) {
      if (res.status === 200 && Array.isArray(res.data)) {
        ROOMS = res.data;
        var free = {};
        res.data.forEach(function (r) { free[r.id] = r.free; });
        return free;
      }
      if (res.data && res.data.error) { throw { message: res.data.error }; }
      // Στατική φιλοξενία (π.χ. GitHub Pages): δεν υπάρχει API.
      if (res.status === 404 || res.status === 405 || res.status === 200) { throw { noServer: true }; }
      throw { message: 'Ο server αντιμετώπισε πρόβλημα. Δοκίμασε ξανά σε λίγο.' };
    }, function () {
      throw { noServer: true };
    });
  }

  // Επιστρέφει συνάρτηση free(roomId, start, end) για όλες τις ώρες από from έως to.
  function loadAvailability(date, from, to) {
    function local(roomId, start, end) { return isFree(roomId, date, start, end); }
    if (demo) { return Promise.resolve(local); }
    var hours = [];
    for (var h = from; h < to; h++) { hours.push(h); }
    return Promise.all(hours.map(function (h) { return fetchHour(date, h); })).then(function (maps) {
      return function (roomId, start, end) {
        for (var h = start; h < end; h++) {
          if (!maps[h - from] || !maps[h - from][roomId]) { return false; }
        }
        return true;
      };
    }).catch(function (e) {
      if (!e.noServer) { throw e; }
      startDemo();
      return local;
    });
  }

  // Μήνυμα του server κάτω από τη φόρμα. Με κενό κείμενο κρύβεται.
  function formMessage(form, text) {
    var el = $('server-error');
    if (!el) {
      el = document.createElement('p');
      el.id = 'server-error';
      el.className = 'error';
      el.setAttribute('role', 'alert');
      form.parentNode.insertBefore(el, form.nextSibling);
    }
    el.textContent = text ? 'Σφάλμα: ' + text : '';
    el.hidden = !text;
  }

  function esc(v) {
    return String(v).replace(/[&<>"]/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c];
    });
  }

  /* ---------- Σφάλματα ---------- */
  function clearErrors(form) {
    var s = $('error-summary');
    s.hidden = true;
    s.innerHTML = '';
    Array.prototype.forEach.call(form.querySelectorAll('.error'), function (e) { e.parentNode.removeChild(e); });
    Array.prototype.forEach.call(form.querySelectorAll('[aria-invalid]'), function (el) {
      el.removeAttribute('aria-invalid');
      var h = el.getAttribute('data-hint');
      if (h !== null) {
        if (h) { el.setAttribute('aria-describedby', h); } else { el.removeAttribute('aria-describedby'); }
        el.removeAttribute('data-hint');
      }
    });
  }

  function showErrors(form, errs) {
    clearErrors(form);
    var html = '<h2>Διόρθωσε ' + errs.length + (errs.length === 1 ? ' πεδίο' : ' πεδία') + ' για να συνεχίσεις</h2><ul>';
    errs.forEach(function (e) {
      var el = $(e.field);
      var hint = el.getAttribute('aria-describedby') || '';
      el.setAttribute('data-hint', hint);
      var span = document.createElement('span');
      span.className = 'error';
      span.id = e.field + '-error';
      span.textContent = 'Σφάλμα: ' + e.msg;
      el.parentNode.appendChild(span);
      el.setAttribute('aria-invalid', 'true');
      el.setAttribute('aria-describedby', (hint + ' ' + span.id).trim());
      html += '<li><a href="#' + e.field + '">' + e.msg + '</a></li>';
    });
    var s = $('error-summary');
    s.innerHTML = html + '</ul>';
    s.hidden = false;
    s.focus();
  }

  function initErrorSummaryLinks() {
    $('error-summary').addEventListener('click', function (ev) {
      var a = ev.target.closest('a');
      if (!a) { return; }
      ev.preventDefault();
      $(a.getAttribute('href').slice(1)).focus();
    });
  }

  /* ---------- Σελίδα αναζήτησης ---------- */
  function validateSearch(v) {
    var errs = [], today = todayStr(), now = new Date().getHours();
    if (!v.date) {
      errs.push({ field: 'mera', msg: 'Διάλεξε ημερομηνία.' });
    } else if (!parseDate(v.date) || v.date < today) {
      errs.push({ field: 'mera', msg: 'Η ημερομηνία έχει περάσει. Διάλεξε σημερινή ή μελλοντική μέρα.' });
    }
    if (v.start === '') {
      errs.push({ field: 'ora', msg: 'Διάλεξε ώρα έναρξης.' });
    } else if (v.date === today && +v.start <= now) {
      errs.push({ field: 'ora', msg: 'Αυτή η ώρα έχει ήδη περάσει. Διάλεξε μεταγενέστερη ώρα.' });
    }
    if (v.dur === '') {
      errs.push({ field: 'diarkeia', msg: 'Διάλεξε διάρκεια.' });
    } else if (v.start !== '' && +v.start + +v.dur > CLOSE) {
      errs.push({ field: 'diarkeia', msg: 'Η βιβλιοθήκη κλείνει στις 22:00. Διάλεξε μικρότερη διάρκεια ή νωρίτερη ώρα.' });
    }
    if (v.people !== '' && !(/^\d+$/.test(v.people) && +v.people >= 1 && +v.people <= 6)) {
      errs.push({ field: 'atoma', msg: 'Γράψε αριθμό ατόμων από 1 έως 6.' });
    }
    return errs;
  }

  function suggest(free, date, start, dur, people) {
    var list = [], isToday = date === todayStr(), now = new Date().getHours();
    for (var s = start - 3; s <= start + 3; s++) {
      if (s === start || s < OPEN || s + dur > CLOSE || (isToday && s <= now)) { continue; }
      if (freeRooms(free, s, dur, people).length) { list.push({ s: s, d: dur, label: 'Άλλη ώρα: ' + timeRange(s, dur) }); }
    }
    for (var d = dur - 1; d >= 1; d--) {
      if (freeRooms(free, start, d, people).length) {
        list.push({ s: start, d: d, label: 'Μικρότερη διάρκεια (' + hoursText(d) + '): ' + timeRange(start, d) });
        break;
      }
    }
    return list;
  }

  function roomInfo(r) {
    return '<h3>' + esc(r.name) + '</h3>' +
      '<p>' + esc(r.floor) + '. Χωρητικότητα: ' + esc(r.capacity) + ' άτομα.</p>' +
      '<p>Εξοπλισμός: ' + esc(r.equipment.join(', ')) + '.</p>';
  }
  function takenItem(r) {
    return '<li class="room taken">' + roomInfo(r) + '<p><strong>Κατειλημμένη</strong></p></li>';
  }

  function renderResults(free, date, start, dur, people) {
    var out = $('apotelesmata');
    var rooms = freeRooms(free, start, dur, people);
    var taken = fitting(people).filter(function (r) { return rooms.indexOf(r) === -1; });
    var when = longDate(date) + ', ' + timeRange(start, dur);
    var h;
    if (rooms.length) {
      h = '<h2 id="apot-titlos" tabindex="-1">' +
        (rooms.length === 1 ? '1 διαθέσιμη αίθουσα' : rooms.length + ' διαθέσιμες αίθουσες') +
        ' για ' + when + '</h2><ul class="rooms">';
      rooms.forEach(function (r) {
        var url = 'kratisi.html?aithousa=' + r.id + '&mera=' + date + '&ora=' + start + '&diarkeia=' + dur;
        h += '<li class="room">' + roomInfo(r) +
          '<a class="btn" href="' + esc(url) + '">Κράτηση<span class="sr-only"> για την ' + esc(r.name) + '</span></a></li>';
      });
      h += taken.map(takenItem).join('') + '</ul>';
    } else {
      var sug = suggest(free, date, start, dur, people);
      h = '<h2 id="apot-titlos" tabindex="-1">Δεν βρέθηκε ελεύθερη αίθουσα για ' + when + '</h2>';
      if (sug.length) {
        h += '<p>Δοκίμασε μία από αυτές τις επιλογές:</p><ul class="suggestions">';
        sug.forEach(function (x) {
          h += '<li><button type="button" class="btn secondary" data-ora="' + x.s + '" data-dur="' + x.d + '">' + x.label + '</button></li>';
        });
        h += '</ul>';
      } else {
        h += '<p>Δοκίμασε άλλη μέρα' + (people ? ' ή μείωσε τον αριθμό ατόμων' : '') + '.</p>';
      }
      if (taken.length) { h += '<ul class="rooms">' + taken.map(takenItem).join('') + '</ul>'; }
    }
    out.innerHTML = h;
    $('apot-titlos').focus();
  }

  function initSearch() {
    var form = $('search-form'), mera = $('mera'), ora = $('ora'), dur = $('diarkeia'), ppl = $('atoma');
    mera.min = todayStr();

    var o = '<option value="">Επίλεξε ώρα</option>';
    for (var h = OPEN; h < CLOSE; h++) { o += '<option value="' + h + '">' + hh(h) + '</option>'; }
    ora.innerHTML = o;
    dur.innerHTML = '<option value="">Επίλεξε διάρκεια</option><option value="1">1 ώρα</option>' +
      '<option value="2">2 ώρες</option><option value="3">3 ώρες</option>';

    var latest = 0; // αγνοεί απαντήσεις από παλιότερες αναζητήσεις

    function run() {
      var current = ++latest;
      formMessage(form, '');
      var v = { date: mera.value, start: ora.value, dur: dur.value, people: ppl.value.trim() };
      var errs = validateSearch(v);
      if (errs.length) {
        $('apotelesmata').innerHTML = '';
        showErrors(form, errs);
        return;
      }
      clearErrors(form);
      var start = +v.start, length = +v.dur, people = v.people ? +v.people : 0;
      $('apotelesmata').innerHTML = '<p role="status">Αναζήτηση…</p>';
      // Φορτώνονται και οι γειτονικές ώρες, για τις εναλλακτικές προτάσεις.
      loadAvailability(v.date, Math.max(OPEN, start - 3), Math.min(CLOSE, start + 3 + length)).then(function (free) {
        if (current === latest) { renderResults(free, v.date, start, length, people); }
      }).catch(function (e) {
        if (current !== latest) { return; }
        $('apotelesmata').innerHTML = '';
        formMessage(form, e.message || 'Κάτι πήγε στραβά. Δοκίμασε ξανά.');
      });
    }

    form.addEventListener('submit', function (ev) { ev.preventDefault(); run(); });
    $('apotelesmata').addEventListener('click', function (ev) {
      var b = ev.target.closest('button[data-ora]');
      if (!b) { return; }
      ora.value = b.getAttribute('data-ora');
      dur.value = b.getAttribute('data-dur');
      run();
    });
    initErrorSummaryLinks();
  }

  /* ---------- Σελίδα κράτησης ---------- */
  function dl(rows) {
    var el = document.createElement('dl');
    el.className = 'details';
    rows.forEach(function (r) {
      var div = document.createElement('div');
      var dt = document.createElement('dt'), dd = document.createElement('dd');
      dt.textContent = r[0];
      dd.textContent = r[1];
      div.appendChild(dt);
      div.appendChild(dd);
      el.appendChild(div);
    });
    return el;
  }

  function showSection(id) {
    ['problem', 'booking', 'confirmation'].forEach(function (s) { $(s).hidden = (s !== id); });
  }
  function showProblem(title, text) {
    $('problem-title').textContent = title;
    $('problem-text').textContent = text;
    showSection('problem');
    document.title = title + ' – Βιβλιοθήκη';
  }

  function initBooking() {
    var q = new URLSearchParams(window.location.search);
    var roomId = Number(q.get('aithousa'));
    var room = roomById(roomId);
    var date = q.get('mera');
    var start = Number(q.get('ora'));
    var dur = Number(q.get('diarkeia'));
    var valid = room && parseDate(date) && date >= todayStr() &&
      start >= OPEN && dur >= 1 && dur <= 3 && start + dur <= CLOSE && q.get('ora') !== '' && q.get('diarkeia') !== '';

    if (!valid) {
      showProblem('Δεν έχεις επιλέξει αίθουσα',
        'Πρώτα βρες μια ελεύθερη αίθουσα για τη μέρα και την ώρα που θέλεις και μετά πάτα «Κράτηση».');
      return;
    }

    function takenMessage() {
      showProblem('Η αίθουσα δεν είναι πια ελεύθερη',
        'Η ' + room.name + ' κρατήθηκε για ' + longDate(date) + ', ' + timeRange(start, dur) +
        '. Κάνε νέα αναζήτηση για να δεις άλλες ελεύθερες αίθουσες.');
      $('problem-title').focus();
    }

    function buildRows() {
      return [
        ['Αίθουσα', room.name],
        ['Όροφος', room.floor],
        ['Ημερομηνία', longDate(date)],
        ['Ώρες', timeRange(start, dur) + ' (' + hoursText(dur) + ')']
      ];
    }
    var summaryRows = buildRows();
    $('summary').appendChild(dl(summaryRows));
    showSection('booking');

    $('back-link').addEventListener('click', function (ev) {
      if (window.history.length > 1 && document.referrer.indexOf('index.html') !== -1) {
        ev.preventDefault();
        window.history.back();
      }
    });

    var form = $('booking-form');
    var sending = false;

    // Έλεγχος διαθεσιμότητας κατά το άνοιγμα της σελίδας.
    var ready = loadAvailability(date, start, start + dur).then(function (free) {
      room = roomById(roomId) || room;
      if (!free(room.id, start, start + dur)) { takenMessage(); }
    }).catch(function (e) {
      formMessage(form, e.message || 'Κάτι πήγε στραβά. Δοκίμασε ξανά.');
    });

    function confirmBooking(code, name, am, email) {
      $('kodikos').textContent = code;
      $('confirmation-details').appendChild(dl(summaryRows.concat([
        ['Ονοματεπώνυμο', name],
        ['Αρ. ταυτότητας', am],
        ['Email', email]
      ])));
      formMessage(form, '');
      showSection('confirmation');
      document.title = 'Επιβεβαίωση κράτησης – Βιβλιοθήκη';
      $('confirmation-title').focus();
    }

    function demoBooking(name, am, email) {
      if (!isFree(room.id, date, start, start + dur)) { takenMessage(); return; }
      var list = loadSession();
      list.push({ room: room.id, date: date, start: start, end: start + dur });
      saveSession(list);
      confirmBooking('ΒΙΒ-' + (1000 + Math.floor(Math.random() * 9000)), name, am, email);
    }

    function sendBooking(name, am, email) {
      return request('api/bookings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ room: room.id, date: date, time: hh(start), duration: dur, name: name, email: email })
      }).then(function (res) {
        if (res.status === 201 && res.data && res.data.code) {
          confirmBooking(res.data.code, name, am, email);
        } else {
          formMessage(form, (res.data && res.data.error) || 'Η κράτηση δεν ολοκληρώθηκε. Δοκίμασε ξανά.');
        }
      }, function () {
        // Ο server υπήρχε αλλά δεν απάντησε: δεν ξέρουμε αν αποθηκεύτηκε, άρα όχι ψεύτικη επιβεβαίωση.
        formMessage(form, 'Δεν λάβαμε απάντηση από τον server. Η κράτηση ίσως δεν καταχωρήθηκε. Έλεγξε τη διαθεσιμότητα πριν ξαναδοκιμάσεις.');
      });
    }

    form.addEventListener('submit', function (ev) {
      ev.preventDefault();
      if (sending) { return; }
      formMessage(form, '');
      var name = $('onoma').value.trim(), am = $('am').value.trim(), email = $('email').value.trim();
      var errs = [];
      if (!name) {
        errs.push({ field: 'onoma', msg: 'Γράψε το ονοματεπώνυμό σου, π.χ. Μαρία Παπαδοπούλου.' });
      } else if (!/\S+\s+\S+/.test(name)) {
        errs.push({ field: 'onoma', msg: 'Γράψε όνομα και επώνυμο, π.χ. Μαρία Παπαδοπούλου.' });
      }
      if (!am) {
        errs.push({ field: 'am', msg: 'Γράψε τον αριθμό φοιτητικής ταυτότητας, π.χ. 2021123.' });
      } else if (!/^\d{7,8}$/.test(am)) {
        errs.push({ field: 'am', msg: 'Ο αριθμός έχει 7 ή 8 ψηφία και μόνο αριθμούς, π.χ. 2021123.' });
      }
      if (!email) {
        errs.push({ field: 'email', msg: 'Γράψε το email του πανεπιστημίου, π.χ. mpapadopoulou@uni.gr.' });
      } else if (!/^[^\s@]+@[^\s@]+\.gr$/i.test(email)) {
        errs.push({ field: 'email', msg: 'Το email δεν είναι σωστό. Χρησιμοποίησε τη μορφή onoma@uni.gr.' });
      }
      if (errs.length) { showErrors(form, errs); return; }
      clearErrors(form);

      sending = true; // αποφυγή διπλής υποβολής
      ready.then(function () {
        if ($('booking').hidden) { return; }
        if (demo) { demoBooking(name, am, email); return; }
        return sendBooking(name, am, email);
      }).then(function () { sending = false; });
    });

    $('print-btn').addEventListener('click', function () { window.print(); });
    initErrorSummaryLinks();
  }

  /* ---------- Εκκίνηση ---------- */
  var page = document.body.getAttribute('data-page');
  if (page === 'anazitisi' || page === 'kratisi') { initDemoNotice(); }
  if (page === 'anazitisi') { initSearch(); }
  if (page === 'kratisi') { initBooking(); }
})();