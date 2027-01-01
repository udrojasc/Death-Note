(function () {
  'use strict';

  const SUPERVISORS = ['Frank Carrion', 'Yudy Cordova', 'Josue Antuares', 'Ulises Rojas'];
  const config = window.APP_CONFIG || { apiBaseUrl: '', demoMode: true };
  const isDemo = config.demoMode === true;
  const isSharedSheets = config.sharedSheetsMode === true;
  const storageKey = 'preventiva-followups-v1';
  // Fictional records are used only to preview the interface.
  const DEMO_ADVISORS = [
    { id: 'DEMO-001', usuario: 'DEMO001', nombre: 'Asesor de prueba 01', supervisor: 'Frank Carrion', base: 'BASE DEMO', estado: 'Activo' },
    { id: 'DEMO-002', usuario: 'DEMO002', nombre: 'Asesor de prueba 02', supervisor: 'Yudy Cordova', base: 'BASE DEMO', estado: 'Activo' },
    { id: 'DEMO-003', usuario: 'DEMO003', nombre: 'Asesor de prueba 03', supervisor: 'Josue Antuares', base: 'BASE DEMO', estado: 'Activo' },
    { id: 'DEMO-004', usuario: 'DEMO004', nombre: 'Asesor de prueba 04', supervisor: 'Ulises Rojas', base: 'BASE DEMO', estado: 'Activo' }
  ];

  let currentSupervisor = '';
  let advisors = [];
  let followups = [];
  let qualityAlerts = [];
  let activeQualityAlertId = '';
  let qualityPollTimer = null;
  let editingFollowupId = '';
  let toastTimer = null;
  let dotaSyncTimer = null;
  let dotaSyncInProgress = false;
  let lastDotaSyncAt = '';
  let isDotaConnected = false;
  let lastDotaSyncError = '';
  const DOTA_REFRESH_INTERVAL_MS = Math.max(60_000, Number(config.dotaRefreshIntervalMs) || 300_000);

  const $ = (id) => document.getElementById(id);
  const esc = (value) => String(value == null ? '' : value).replace(/[&<>"']/g, (ch) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[ch]));
  const asDate = (value) => value ? new Date(value) : null;
  const dateTime = (value) => {
    const d = asDate(value);
    return d && !Number.isNaN(d.getTime()) ? new Intl.DateTimeFormat('es-PE', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'America/Lima' }).format(d) : '—';
  };
  const dateOnly = (value) => {
    const d = asDate(value);
    return d && !Number.isNaN(d.getTime()) ? new Intl.DateTimeFormat('es-PE', { dateStyle: 'medium', timeZone: 'America/Lima' }).format(d) : '—';
  };
  const localInputDate = (d) => {
    const pad = (n) => String(n).padStart(2, '0');
    return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + 'T' + pad(d.getHours()) + ':' + pad(d.getMinutes());
  };
  const monthNow = () => {
    const d = new Date();
    return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0');
  };
  const dateKey = (value) => {
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return '';
    const parts = new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', day: '2-digit', timeZone: 'America/Lima' }).formatToParts(d);
    return parts.find((p) => p.type === 'year').value + '-' + parts.find((p) => p.type === 'month').value + '-' + parts.find((p) => p.type === 'day').value;
  };
  const monthKey = (value) => {
    const d = new Date(value);
    if (Number.isNaN(d.getTime())) return '';
    const parts = new Intl.DateTimeFormat('en-CA', { year: 'numeric', month: '2-digit', timeZone: 'America/Lima' }).formatToParts(d);
    return parts.find((p) => p.type === 'year').value + '-' + parts.find((p) => p.type === 'month').value;
  };
  const makeId = () => (window.crypto && window.crypto.randomUUID) ? window.crypto.randomUUID() : 'f-' + Date.now() + '-' + Math.random().toString(16).slice(2);
  const advisorById = (advisorId) => advisors.find((a) => String(a.id) === String(advisorId));
  const normalizeText = (value) => String(value == null ? '' : value).trim().normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  const isActive = (a) => ['activo', 'ojt'].includes(normalizeText(a.estado));

  async function request(path, options) {
    const base = String(config.apiBaseUrl || '').replace(/\/$/, '');
    const response = await fetch(base + path, Object.assign({
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json' }
    }, options || {}));
    const payload = response.status === 204 ? null : await response.json().catch(() => null);
    if (!response.ok) throw new Error(payload && payload.error ? payload.error : 'Error del servicio (' + response.status + ').');
    return payload;
  }

  function showToast(message, error) {
    const node = $('toast');
    node.textContent = message;
    node.classList.toggle('error', !!error);
    node.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => node.classList.remove('show'), 3300);
  }

  function readLocal() {
    try { return JSON.parse(localStorage.getItem(storageKey) || '[]'); }
    catch (e) { return []; }
  }
  function writeLocal() { localStorage.setItem(storageKey, JSON.stringify(followups)); }

  async function loadData() {
    if (isDemo) {
      try {
        const roster = await request('/api/dota');
        advisors = Array.isArray(roster) ? roster : (roster.advisors || []);
        if (!advisors.length) throw new Error('La DOTA pública no devolvió asesores.');
        lastDotaSyncAt = roster.sync && roster.sync.syncedAt ? roster.sync.syncedAt : new Date().toISOString();
        isDotaConnected = true;
      } catch (error) {
        advisors = DEMO_ADVISORS.slice();
        isDotaConnected = false;
        lastDotaSyncError = error.message || 'No se pudo leer la DOTA pública.';
      }
      followups = readLocal();
    } else {
      const roster = await request('/api/advisors');
      advisors = Array.isArray(roster) ? roster : (roster.advisors || []);
      lastDotaSyncAt = roster.sync && roster.sync.syncedAt ? roster.sync.syncedAt : new Date().toISOString();
      isDotaConnected = true;
      const rows = await request('/api/followups');
      followups = Array.isArray(rows) ? rows : (rows.followups || []);
    }
    advisors = advisors.map((a) => ({
      id: a.id || a.usuario,
      usuario: a.usuario || '',
      nombre: a.nombre || a.apellidosYNombres || a['Apellidos y Nombres'] || a.usuario || 'Asesor sin nombre',
      supervisor: String(a.supervisor || a['Supervisor'] || '').trim(),
      base: String(a.nuevaBase || a['Nueva Base'] || a.base || '').trim(),
      estado: String(a.estado || a['Estado'] || 'Activo').trim()
    }));
  }

  function updateConnectionState() {
    $('connectionText').textContent = isDotaConnected ? 'DOTA conectada' : 'DOTA sin conexión';
    $('connectionText').parentElement.classList.toggle('connected', isDotaConnected);
    $('modeBanner').classList.toggle('hidden', !isDemo);
    if ($('refreshDotaBtn')) $('refreshDotaBtn').classList.remove('hidden');
    if ($('dotaSyncStatus')) $('dotaSyncStatus').classList.remove('hidden');
    updateDotaSyncStatus(lastDotaSyncAt, lastDotaSyncError);
  }

  function updateDotaSyncStatus(timestamp, error) {
    const node = $('dotaSyncStatus');
    if (!node) return;
    node.classList.toggle('sync-error', !!error);
    if (error) {
      node.textContent = 'DOTA: error de sincronización';
      node.title = error;
      return;
    }
    if (!timestamp) {
      node.textContent = 'DOTA: pendiente';
      node.title = 'Esperando la primera sincronización.';
      return;
    }
    const date = new Date(timestamp);
    const label = Number.isNaN(date.getTime())
      ? '—'
      : new Intl.DateTimeFormat('es-PE', { hour: '2-digit', minute: '2-digit', timeZone: 'America/Lima' }).format(date);
    node.textContent = 'DOTA actualizada ' + label;
    node.title = 'Última sincronización: ' + dateTime(timestamp);
  }

  async function refreshDotaRoster(silent) {
    if (dotaSyncInProgress) return;
    dotaSyncInProgress = true;
    const selectedAdvisor = $('agentSelect').value;
    try {
      const payload = await request((isDemo ? '/api/dota' : '/api/advisors') + '?refresh=1');
      const rows = Array.isArray(payload) ? payload : payload.advisors;
      if (!Array.isArray(rows) || !rows.length) throw new Error('La sincronización no devolvió asesores.');
      advisors = rows.map((a) => ({
        id: a.id || a.usuario,
        usuario: a.usuario || '',
        nombre: a.nombre || a.apellidosYNombres || a['Apellidos y Nombres'] || a.usuario || 'Asesor sin nombre',
        supervisor: String(a.supervisor || a['Supervisor'] || '').trim(),
        base: String(a.nuevaBase || a['Nueva Base'] || a.base || '').trim(),
        estado: String(a.estado || a['Estado'] || 'Activo').trim()
      }));
      renderAgentOptions();
      if (selectedAdvisor && Array.from($('agentSelect').options).some((option) => option.value === selectedAdvisor)) {
        $('agentSelect').value = selectedAdvisor;
      }
      renderReportAgentOptions();
      lastDotaSyncAt = payload.sync && payload.sync.syncedAt ? payload.sync.syncedAt : new Date().toISOString();
      isDotaConnected = true;
      lastDotaSyncError = '';
      updateConnectionState();
      if (!silent) showToast('DOTA actualizada correctamente.');
    } catch (error) {
      isDotaConnected = false;
      lastDotaSyncError = error.message || 'Error de conexión';
      updateConnectionState();
      updateDotaSyncStatus('', error.message || 'Error de conexión');
      if (!silent) showToast(error.message || 'No se pudo actualizar la DOTA.', true);
    } finally {
      dotaSyncInProgress = false;
    }
  }

  function startDotaAutoRefresh() {
    if (dotaSyncTimer) return;
    dotaSyncTimer = window.setInterval(() => refreshDotaRoster(true), DOTA_REFRESH_INTERVAL_MS);
    document.addEventListener('visibilitychange', () => {
      if (!document.hidden && (!lastDotaSyncAt || Date.now() - new Date(lastDotaSyncAt).getTime() >= DOTA_REFRESH_INTERVAL_MS)) {
        refreshDotaRoster(true);
      }
    });
  }

  function renderLogin() {
    $('supervisorButtons').innerHTML = SUPERVISORS.map((name) =>
      '<button class="supervisor-choice" type="button" data-supervisor="' + esc(name) + '">' + esc(name) + '<small>' + (isDemo ? 'Vista de prueba →' : 'Ingresar →') + '</small></button>'
    ).join('');
    document.querySelector('.login-password-field').classList.toggle('hidden', isDemo);
    $('loginMessage').textContent = isDemo
      ? 'Vista de demostración. Los registros de esta vista no se comparten.'
      : isSharedSheets ? 'Selecciona tu supervisor para acceder al espacio compartido.' : 'Selecciona tu usuario e ingresa tu contraseña para entrar.';
    $('loginFoot').textContent = isDemo ? 'Vista de demostración' : isSharedSheets ? 'Datos compartidos en Google Sheets' : 'Acceso individual · Sesión protegida';
    document.querySelector('.login-password-field').classList.toggle('hidden', isDemo || isSharedSheets);
  }

  async function signInSharedSupervisor(name) {
    $('loginMessage').textContent = 'Conectando con los datos compartidos...';
    try {
      await loadData();
      updateConnectionState();
      updateDotaSyncStatus(lastDotaSyncAt);
      startDotaAutoRefresh();
      enterApp(name);
      await refreshQualityAlerts(true);
      startQualityPolling();
    } catch (error) { $('loginMessage').textContent = error.message || 'No se pudo conectar con Google Sheets.'; }
  }

  async function signInSupervisor(name) {
    const password = $('loginPassword').value;
    if (!password) {
      $('loginMessage').textContent = 'Ingresa tu contraseña antes de seleccionar tu usuario.';
      $('loginPassword').focus();
      return;
    }
    $('loginMessage').textContent = 'Verificando acceso...';
    try {
      await request('/api/auth/login', {
        method: 'POST',
        body: JSON.stringify({ supervisor: name, password })
      });
      $('loginPassword').value = '';
      await loadData();
      updateConnectionState();
      updateDotaSyncStatus(lastDotaSyncAt);
      startDotaAutoRefresh();
      enterApp(name);
      await refreshQualityAlerts(true);
      startQualityPolling();
    } catch (error) {
      $('loginMessage').textContent = error.message || 'No se pudo iniciar sesión.';
      $('loginPassword').value = '';
      $('loginPassword').focus();
    }
  }

  function enterApp(name) {
    currentSupervisor = name;
    document.body.classList.remove('theme-frank', 'theme-josue', 'theme-yudy', 'theme-ulises');
    const themeClass = { 'Frank Carrion': 'theme-frank', 'Josue Antuares': 'theme-josue', 'Yudy Cordova': 'theme-yudy', 'Ulises Rojas': 'theme-ulises' }[name];
    if (themeClass) document.body.classList.add(themeClass);
    $('loginScreen').classList.add('hidden');
    $('appShell').classList.remove('hidden');
    $('sideSupervisor').textContent = name;
    $('userAvatar').textContent = name.split(' ').map((x) => x[0]).slice(0, 2).join('').toUpperCase();
    $('topAvatar').textContent = $('userAvatar').textContent;
    $('todayLabel').textContent = new Intl.DateTimeFormat('es-PE', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'America/Lima' }).format(new Date());
    $('supervisorSelect').value = name;
    $('registeredAt').textContent = dateTime(new Date().toISOString());
    renderAgentOptions();
    renderReportAgentOptions();
    renderAll();
    if (!isDemo) {
      $('modeBanner').classList.add('hidden');
      $('pendingOwnerFilter').value = 'mine';
    }
  }

  function renderSupervisorOptions() {
    $('supervisorSelect').innerHTML = SUPERVISORS.map((name) => '<option value="' + esc(name) + '">' + esc(name) + '</option>').join('');
  }

  function renderAgentOptions() {
    const selectedAgent = $('agentSelect').value;
    const supervisor = $('supervisorSelect').value;
    const base = $('baseSelect').value;
    const active = advisors.filter(isActive);
    const bases = Array.from(new Set(active.map((a) => a.base).filter(Boolean))).sort((a, b) => a.localeCompare(b, 'es'));
    $('baseSelect').innerHTML = '<option value="">Todas las bases</option>' + bases.map((b) => '<option value="' + esc(b) + '">' + esc(b) + '</option>').join('');
    if (bases.includes(base)) $('baseSelect').value = base;

    // Both filters apply together: an adviser must match the selected supervisor AND base.
    const options = active.filter((a) =>
      (!supervisor || normalizeText(a.supervisor) === normalizeText(supervisor)) &&
      (!base || normalizeText(a.base) === normalizeText(base))
    ).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es', { sensitivity: 'base' }));
    $('agentSelect').innerHTML = '<option value="">Selecciona un asesor</option>' + options.map((a) =>
      '<option value="' + esc(a.id) + '">' + esc(a.nombre) + (a.usuario ? ' · ' + esc(a.usuario) : '') + '</option>'
    ).join('');
    $('agentSelect').disabled = options.length === 0;
    $('agentInfo').textContent = isDotaConnected
      ? options.length + ' asesor(es) disponible(s) con los filtros seleccionados.'
      : 'No se pudo conectar la dotación real. Se muestran datos de demostración.';
    if (options.some((a) => String(a.id) === selectedAgent)) $('agentSelect').value = selectedAgent;
  }

  function renderReportAgentOptions() {
    const current = $('reportAgent').value;
    // Include former advisers from DOTA and audit-only records that could not be reconciled.
    const reportAdvisors = new Map(advisors.map((advisor) => [String(advisor.id), advisor]));
    followups.forEach((item) => {
      const id = String(item.advisorId || '');
      if (id && !reportAdvisors.has(id)) {
        reportAdvisors.set(id, {
          id,
          usuario: '',
          nombre: item.advisorName || 'Asesor de auditoría',
          supervisor: item.advisorSupervisor || item.supervisor || '',
        });
      }
    });
    const list = Array.from(reportAdvisors.values()).sort((a, b) => a.nombre.localeCompare(b.nombre, 'es'));
    $('reportAgent').innerHTML = '<option value="">Selecciona un asesor</option>' + list.map((a) =>
      '<option value="' + esc(a.id) + '">' + esc(a.nombre) + ' · ' + esc(a.supervisor || 'Sin supervisor') + '</option>'
    ).join('');
    if (list.some((a) => String(a.id) === current)) $('reportAgent').value = current;
  }

  function renderPending() {
    const scope = $('pendingOwnerFilter').value;
    const now = Date.now();
    const open = followups.filter((f) => !f.result && (scope === 'all' || f.createdBy === currentSupervisor));
    const overdue = open.filter((f) => new Date(f.reviewAt).getTime() < now).sort((a, b) => new Date(a.reviewAt) - new Date(b.reviewAt));
    const upcoming = open.filter((f) => new Date(f.reviewAt).getTime() >= now).sort((a, b) => new Date(a.reviewAt) - new Date(b.reviewAt));
    $('overdueCount').textContent = overdue.length;
    $('upcomingCount').textContent = upcoming.length;
    $('pendingBadge').textContent = open.length;
    $('overdueSummary').textContent = overdue.length;
    $('upcomingSummary').textContent = upcoming.length;
    $('pendingBadge').classList.toggle('has-overdue', overdue.length > 0);
    $('pendingOverdue').innerHTML = overdue.length ? overdue.map(cardHtml).join('') : '<div class="empty-state">No tienes revisiones vencidas.<br>Buen trabajo manteniendo el control.</div>';
    $('pendingUpcoming').innerHTML = upcoming.length ? upcoming.map(cardHtml).join('') : '<div class="empty-state">No hay revisiones próximas.<br>Los nuevos compromisos aparecerán aquí.</div>';
  }

  function cardHtml(f) {
    const a = advisorById(f.advisorId);
    const isOverdue = new Date(f.reviewAt).getTime() < Date.now();
    return '<article class="followup-card"><div class="followup-top"><div><div class="followup-name">' + esc(a ? a.nombre : f.advisorName || 'Asesor') + '</div><div class="followup-sub">' + esc(f.createdBy || '—') + ' · Registrado ' + esc(dateOnly(f.createdAt)) + '</div></div><span class="category-chip">' + esc(f.category) + '</span></div><p class="followup-objective">' + esc(f.objective) + '</p><div class="followup-meta"><span>' + (isOverdue ? '<strong>Vencido:</strong> ' : 'Revisar: ') + esc(dateTime(f.reviewAt)) + '</span><button class="review-button" type="button" data-review="' + esc(f.id) + '">Evaluar →</button></div></article>';
  }

  function renderReport() {
    const advisorId = $('reportAgent').value;
    const month = $('reportMonth').value || monthNow();
    if (!advisorId) {
      $('reportEmpty').classList.remove('hidden');
      $('reportContent').classList.add('hidden');
      return;
    }
    const rows = followups.filter((f) => String(f.advisorId) === String(advisorId) && monthKey(f.createdAt) === month)
      .sort((a, b) => new Date(b.createdAt) - new Date(a.createdAt));
    const improved = rows.filter((f) => f.result === 'Mejoró').length;
    const notImproved = rows.filter((f) => f.result === 'No Mejoró').length;
    const pending = rows.filter((f) => !f.result).length;
    $('reportEmpty').classList.add('hidden');
    $('reportContent').classList.remove('hidden');
    $('reportPeriod').textContent = month;
    $('reportSummary').innerHTML = [
      ['Alertas registradas', rows.length, 'Total de compromisos creados', ''],
      ['Mejoró', improved, 'Revisiones con evolución favorable', 'good'],
      ['No Mejoró', notImproved, 'Requieren atención y seguimiento', 'bad'],
      ['Pendientes', pending, 'Aún sin resultado de revisión', '']
    ].map((x) => '<div class="stat-card ' + x[3] + '"><span>' + x[0] + '</span><strong>' + x[1] + '</strong><small>' + x[2] + '</small></div>').join('');
    $('reportTable').innerHTML = rows.length ? rows.map((f) => {
      const resultClass = f.result === 'Mejoró' ? 'result-good' : f.result === 'No Mejoró' ? 'result-bad' : 'result-pending';
      return '<tr><td>' + esc(dateTime(f.createdAt)) + '</td><td>' + esc(f.category) + '</td><td>' + esc(f.objective) + (f.reviewNote ? '<br><small>' + esc(f.reviewNote) + '</small>' : '') + '</td><td>' + esc(dateTime(f.reviewAt)) + '</td><td><span class="result-tag ' + resultClass + '">' + esc(f.result || 'Pendiente') + '</span></td><td>' + esc(f.discipline || '—') + '</td></tr>';
    }).join('') : '<tr><td colspan="6">No hay alertas registradas para este asesor durante el mes seleccionado.</td></tr>';
  }

  function renderSupervisorDashboard() {
    const day = $('supervisorDay').value || dateKey(new Date().toISOString());
    const month = $('supervisorMonth').value || monthNow();
    const dayRows = followups.filter((f) => dateKey(f.createdAt) === day);
    const monthRows = followups.filter((f) => monthKey(f.createdAt) === month);
    const supervisors = ['Frank Carrion', 'Josue Antuares', 'Yudy Cordova', 'Ulises Rojas'];
    const categories = ['Retención', 'Contacto efectivo', 'Adherencia', 'Ventas', 'APEX', 'Penalidades', 'Faltas y Tardanzas', 'Calidad', 'TNPS'];
    const colors = ['#6f5bd3','#27865d','#397bd0','#c49a27','#cf7048','#8a6b9e','#bd5963','#5b8790','#7c8798'];
    const getOwner = (f) => f.createdBy || f.supervisor || 'Sin asignar';
    const stats = supervisors.map((name) => {
      const rows = monthRows.filter((f) => getOwner(f) === name);
      const closed = rows.filter((f) => f.result && f.reviewedAt);
      const onTime = closed.filter((f) => dateKey(f.reviewedAt) === dateKey(f.reviewAt)).length;
      const late = closed.length - onTime;
      const overdueOpen = followups.filter((f) => getOwner(f) === name && !f.result && new Date(f.reviewAt).getTime() < Date.now()).length;
      const categoryCounts = categories.map((category) => rows.filter((f) => normalizeText(f.category) === normalizeText(category)).length);
      const daily = dayRows.filter((f) => getOwner(f) === name).length;
      return { name, rows, total: rows.length, daily, closed: closed.length, onTime, late, overdueOpen, rate: closed.length ? onTime / closed.length * 100 : null, categoryCounts };
    });
    const total = monthRows.length;
    const closedAll = monthRows.filter((f) => f.result && f.reviewedAt);
    const onTimeAll = closedAll.filter((f) => dateKey(f.reviewedAt) === dateKey(f.reviewAt)).length;
    const overdueAll = followups.filter((f) => !f.result && new Date(f.reviewAt).getTime() < Date.now()).length;
    const punctuality = closedAll.length ? Math.round(onTimeAll / closedAll.length * 100) : null;
    $('supervisorRankingPeriod').textContent = month;
    $('dailyChartSubtitle').textContent = 'Registros del ' + day;
    const kpis = [
      ['Compromisos del mes', total, 'Todos los indicadores', 'blue'],
      ['Puntualidad de cierre', punctuality === null ? '—' : punctuality + '%', closedAll.length + ' compromisos cerrados', 'green'],
      ['Vencidos abiertos', overdueAll, 'Pendientes fuera de fecha', 'red']
    ];
    $('supervisorKpis').innerHTML = kpis.map((k) => '<article class="supervisor-kpi '+k[3]+'"><span>'+k[0]+'</span><strong>'+k[1]+'</strong><small>'+k[2]+'</small></article>').join('');

    const barList = (items, key, max) => items.map((s) => {
      const value = s[key], pct = max ? value / max * 100 : 0;
      return '<div class="supervisor-bar-row"><div class="supervisor-bar-meta"><strong>'+esc(s.name)+'</strong><b>'+value+'</b></div><div class="supervisor-bar-track"><i style="width:'+pct+'%"></i></div></div>';
    }).join('');
    const dailySorted = [...stats].sort((x,y)=>y.daily-x.daily);
    $('dailySupervisorChart').innerHTML = barList(dailySorted,'daily',Math.max(1,...dailySorted.map(s=>s.daily))) || '<div class="empty-state">Sin compromisos registrados en esta fecha.</div>';

    const punctualitySorted = [...stats].sort((x,y)=>(y.rate ?? -1)-(x.rate ?? -1));
    $('monthlySupervisorChart').innerHTML = punctualitySorted.map((s) => {
      const rate = s.rate === null ? null : Math.round(s.rate);
      return '<div class="supervisor-bar-row"><div class="supervisor-bar-meta"><strong>'+esc(s.name)+'</strong><b>'+(rate === null ? '—' : rate+'%')+'</b></div><div class="supervisor-bar-track compliance-track"><i style="width:'+(rate === null ? 0 : rate)+'%"></i></div><small class="bar-detail">'+s.onTime+' en fecha · '+s.late+' fuera de fecha</small></div>';
    }).join('');

    // Matrix: each observable is a row; columns are supervisor-specific counts.
    const totalsByCategory = categories.map((category, idx) => stats.reduce((sum, s) => sum + s.categoryCounts[idx], 0));
    const volumeCell = (count, denominator, className) => {
      const percentage = denominator ? (count / denominator * 100) : 0;
      return '<td class="'+className+'"><span class="matrix-volume"><strong>'+count+'</strong><small>'+percentage.toFixed(1).replace('.', ',')+'%</small></span></td>';
    };
    $('supervisorRankingBody').innerHTML = stats.map((s) => {
      return '<tr><td><strong>'+esc(s.name)+'</strong></td>'+
        s.categoryCounts.map((v, idx) => volumeCell(v, s.total, 'matrix-number')).join('')+
        volumeCell(s.total, s.total, 'matrix-total')+'</tr>';
    }).join('') + '<tr class="matrix-grand-total"><td>Total general</td>'+
      totalsByCategory.map((v) => volumeCell(v, total, '')).join('')+volumeCell(total, total, '')+'</tr>';

    // A second category chart gives an immediate visual of the monthly mix per supervisor.
    const matrix = document.querySelector('.category-matrix-panel');
    let chart = document.getElementById('monthlyCategoryChart');
    if (!chart) {
      const wrap = document.createElement('div');
      wrap.className = 'panel category-chart-panel';
      wrap.innerHTML = '<div class="matrix-heading"><div><span class="list-kicker">COMPOSICIÓN MENSUAL</span><h4>Indicadores por supervisor</h4><p>Proporción de cada tipo de compromiso en el mes.</p></div></div><div id="monthlyCategoryChart" class="category-stack-chart"></div><div id="categoryLegend" class="category-legend"></div>';
      matrix.parentNode.insertBefore(wrap, matrix);
      chart = document.getElementById('monthlyCategoryChart');
    }
    chart.innerHTML = stats.map((s) => {
      const segments = s.categoryCounts.map((v, idx) => v ? '<i title="'+esc(categories[idx])+': '+v+'" style="width:'+(s.total ? v/s.total*100 : 0)+'%;background:'+colors[idx]+'"></i>' : '').join('');
      return '<div class="stack-row"><div class="stack-label"><strong>'+esc(s.name)+'</strong><b>'+s.total+'</b></div><div class="stack-track">'+(segments || '<i class="stack-empty"></i>')+'</div></div>';
    }).join('');
    document.getElementById('categoryLegend').innerHTML = categories.map((c,idx) => '<span><i style="background:'+colors[idx]+'"></i>'+esc(c)+'</span>').join('');
  }

  function renderAll() {
    renderPending();
    renderReport();
    renderSupervisorDashboard();
  }

  function switchView(name) {
    document.querySelectorAll('.view').forEach((v) => v.classList.add('hidden'));
    const viewId = name === 'reports' ? 'reports' : name === 'supervisors' ? 'supervisors' : name === 'quality' ? 'quality' : 'new';
    $('view-' + viewId).classList.remove('hidden');
    document.querySelectorAll('.nav-button').forEach((button) => button.classList.toggle('active', button.dataset.view === name));
    $('pageTitle').textContent = name === 'reports' ? 'Reportes' : name === 'supervisors' ? 'Control de supervisores' : name === 'quality' ? 'Alertas de calidad' : 'Panel principal';
    if (name === 'new') {
      $('registeredAt').textContent = dateTime(new Date().toISOString());
      window.scrollTo({ top: 0, behavior: 'smooth' });
    }
    if (name === 'reports') renderReport();
    if (name === 'supervisors') renderSupervisorDashboard();
    if (name === 'quality') refreshQualityAlerts(true);
    renderPending();
  }

  async function saveFollowup(data) {
    if (isDemo) {
      followups.unshift(data);
      writeLocal();
      return;
    }
    const response = await request('/api/followups', { method: 'POST', body: JSON.stringify(data) });
    followups.unshift(response.followup || data);
  }

  async function updateFollowup(updated) {
    if (isDemo) {
      followups = followups.map((f) => f.id === updated.id ? updated : f);
      writeLocal();
      return;
    }
    await request('/api/followups/' + encodeURIComponent(updated.id), { method: 'PATCH', body: JSON.stringify(updated) });
    followups = followups.map((f) => f.id === updated.id ? updated : f);
  }

  function openReview(followupId) {
    const item = followups.find((f) => f.id === followupId);
    if (!item) return;
    editingFollowupId = followupId;
    const advisor = advisorById(item.advisorId);
    $('reviewContext').innerHTML = '<strong>' + esc(advisor ? advisor.nombre : item.advisorName || 'Asesor') + '</strong><br>' + esc(item.category) + ' · Revisión programada: ' + esc(dateTime(item.reviewAt)) + '<br>' + esc(item.objective);
    $('resultSelect').value = '';
    $('reviewNote').value = '';
    $('disciplineSelect').value = '';
    $('disciplineSelect').innerHTML = '<option value="">Selecciona una medida</option>' + ['Llamado de atención', 'Suspensión', 'Baja'].map((v) => '<option>' + v + '</option>').join('') + (normalizeText(item.category).includes('faltas') || normalizeText(item.category).includes('tardanzas') ? '<option>Cambio de horario</option>' : '');
    $('disciplineWrap').classList.add('hidden');
    $('disciplineSelect').required = false;
    $('reviewDialog').showModal();
  }

  async function submitReview(event) {
    event.preventDefault();
    const item = followups.find((f) => f.id === editingFollowupId);
    if (!item) return;
    const result = $('resultSelect').value;
    const discipline = $('disciplineSelect').value;
    if (!result) return showToast('Selecciona el resultado de la revisión.', true);
    if (!String($('reviewNote').value).trim()) return showToast('Agrega una anotación de seguimiento.', true);
    if (result === 'No Mejoró' && !discipline) return showToast('Selecciona la medida disciplinaria correspondiente.', true);
    if (discipline === 'Cambio de horario' && !(normalizeText(item.category).includes('faltas') || normalizeText(item.category).includes('tardanzas'))) return showToast('El cambio de horario solo aplica a faltas o tardanzas.', true);
    const updated = Object.assign({}, item, {
      result: result,
      reviewNote: $('reviewNote').value.trim(),
      discipline: result === 'No Mejoró' ? discipline : '',
      reviewedAt: new Date().toISOString(),
      reviewedBy: currentSupervisor
    });
    try {
      await updateFollowup(updated);
      $('reviewDialog').close();
      renderAll();
      showToast('Revisión guardada correctamente.');
    } catch (e) {
      showToast(e.message || 'No se pudo guardar la revisión.', true);
    }
  }

  function exportReport() {
    const advisorId = $('reportAgent').value;
    const month = $('reportMonth').value || monthNow();
    if (!advisorId) return showToast('Selecciona un asesor para exportar.', true);
    const advisor = advisorById(advisorId);
    const rows = followups.filter((f) => String(f.advisorId) === String(advisorId) && monthKey(f.createdAt) === month);
    const data = rows.map((f) => ({
      'Asesor': advisor ? advisor.nombre : f.advisorName || '',
      'Usuario': advisor ? advisor.usuario : '',
      'Supervisor del asesor': f.advisorSupervisor || f.supervisor || '',
      'Registrado por': f.createdBy || '',
      'Nueva Base': advisor ? advisor.base : '',
      'Fecha de registro': dateTime(f.createdAt),
      'Observación': f.category,
      'Objetivo específico': f.objective,
      'Fecha de revisión': dateTime(f.reviewAt),
      'Resultado': f.result || 'Pendiente',
      'Anotación de revisión': f.reviewNote || '',
      'Medida disciplinaria': f.discipline || '',
      'Fecha de revisión efectiva': f.reviewedAt ? dateTime(f.reviewedAt) : ''
    }));
    const filename = 'Seguimiento_' + (advisor ? advisor.nombre : 'Asesor').replace(/[^a-z0-9]/gi, '_') + '_' + month + '.xlsx';
    if (window.XLSX) {
      const exportHeaders = ['Asesor', 'Usuario', 'Supervisor del asesor', 'Registrado por', 'Nueva Base', 'Fecha de registro', 'Observación', 'Objetivo específico', 'Fecha de revisión', 'Resultado', 'Anotación de revisión', 'Medida disciplinaria', 'Fecha de revisión efectiva'];
      const ws = XLSX.utils.json_to_sheet(data, { header: exportHeaders });
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, 'Seguimiento');
      XLSX.writeFile(wb, filename);
    } else {
      const header = Object.keys(data[0] || { 'Asesor': '' });
      const csv = [header].concat(data.map((row) => header.map((key) => row[key] || '')))
        .map((line) => line.map((cell) => '"' + String(cell).replace(/"/g, '""') + '"').join(';')).join('\r\n');
      const blob = new Blob(['\ufeff' + csv], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url; link.download = filename.replace(/\.xlsx$/, '.csv'); link.click();
      URL.revokeObjectURL(url);
    }
    showToast('Reporte exportado.');
  }

  async function refreshQualityAlerts(silent) {
    if ((isDemo && !isSharedSheets) || !currentSupervisor) return;
    try {
      const previousIds = new Set(qualityAlerts.map((alert) => alert.id));
      const payload = await request('/api/quality-alerts?supervisor=' + encodeURIComponent(currentSupervisor));
      qualityAlerts = Array.isArray(payload.alerts) ? payload.alerts : [];
      renderQualityAlerts();
      const outstanding = qualityAlerts.filter((alert) => ['pending', 'unassigned'].includes(alert.status)).length;
      $('qualityBadge').textContent = outstanding > 99 ? '99+' : String(outstanding);
      $('qualityBadge').classList.toggle('hidden', outstanding === 0);
      const added = qualityAlerts.filter((alert) => !previousIds.has(alert.id) && ['pending', 'unassigned'].includes(alert.status)).length;
      if (!silent && added) showToast(added + ' nueva(s) alerta(s) de calidad.');
    } catch (error) {
      if (!silent) showToast(error.message || 'No se pudieron actualizar las alertas.', true);
    }
  }

  function renderQualityAlerts() {
    const root = $('qualityAlertList');
    if (!qualityAlerts.length) {
      root.innerHTML = '<div class="empty-state">No tienes alertas de calidad pendientes.<br>Las nuevas auditorías aparecerán aquí automáticamente.</div>';
      return;
    }
    root.innerHTML = qualityAlerts.map((alert) => {
      const statusLabel = alert.status === 'pending' ? 'Pendiente de compromiso' :
        alert.status === 'committed' ? 'Compromiso generado' :
        alert.status === 'closed' ? 'Seguimiento cerrado' : 'Requiere asignación';
      const statusClass = alert.status === 'committed' ? 'committed' : alert.status === 'closed' ? 'closed' : alert.status === 'unassigned' ? 'unassigned' : '';
      const canCommit = alert.status === 'pending' || (alert.status === 'unassigned' && currentSupervisor === 'Ulises Rojas');
      const callLabel = alert.callDate ? dateOnly(alert.callDate) : 'Fecha no disponible';
      const category = alert.errorCategory || 'Sin categoría informada';
      const detail = alert.errorDetail || 'Sin detalle informado';
      const action = canCommit
        ? '<button class="primary-button" type="button" data-quality-commit="' + esc(alert.id) + '">Atender y crear compromiso →</button>'
        : alert.status === 'committed' ? '<span class="form-note">Compromiso #' + esc(alert.commitmentId || 'registrado') + '</span>' :
          alert.status === 'closed' ? '<span class="form-note">Resultado: ' + esc(alert.result || 'Cerrado') + '</span>' :
          '<span class="form-note">No se pudo asociar con un asesor activo de DOTA. Requiere revisión.</span>';
      return '<article class="quality-alert-card"><div class="quality-alert-top"><div><div class="quality-alert-name">' + esc(alert.advisorName || 'Asesor no identificado') + '</div><div class="quality-alert-meta">' + esc(alert.advisorUser || 'Sin usuario') + ' · ' + esc(alert.advisorBase || 'Base no disponible') + ' · Llamada: ' + esc(callLabel) + '</div></div><span class="quality-status ' + statusClass + '">' + esc(statusLabel) + '</span></div><div class="quality-alert-tags"><span class="quality-alert-tag">Monitor: ' + esc(alert.monitor || '—') + '</span><span class="quality-alert-tag">SN: ' + esc(alert.sn || '—') + '</span><span class="quality-alert-tag">N.º llamada: ' + esc(alert.callNumber || '—') + '</span><span class="quality-alert-tag">Supervisor: ' + esc(alert.advisorSupervisor || 'Sin asignar') + '</span></div><p class="quality-alert-detail"><strong>' + esc(category) + '</strong><br>' + esc(detail) + '</p><div class="quality-alert-actions">' + action + '<small class="field-hint">Detectada: ' + esc(dateTime(alert.createdAt)) + '</small></div></article>';
    }).join('');
  }

  function startQualityPolling() {
    if ((isDemo && !isSharedSheets) || qualityPollTimer) return;
    qualityPollTimer = window.setInterval(() => refreshQualityAlerts(true), 60_000);
  }

  function openQualityCommitment(alertId) {
    const alert = qualityAlerts.find((item) => item.id === alertId);
    if (!alert) return;
    activeQualityAlertId = alertId;
    $('qualityCommitmentContext').innerHTML = '<strong>' + esc(alert.advisorName) + '</strong><br>SN ' + esc(alert.sn || '—') + ' · ' + esc(alert.errorCategory || 'Error de calidad') + '<br>' + esc(alert.errorDetail || 'Sin detalle') + '<br><small>Monitor: ' + esc(alert.monitor || '—') + ' · Llamada: ' + esc(dateOnly(alert.callDate)) + '</small>';
    $('qualityObjective').value = 'Corregir el hallazgo de calidad indicado y demostrar la aplicación del procedimiento correcto en las siguientes llamadas. El supervisor verificará la mejora en la fecha programada.';
    $('qualityReviewAt').min = localInputDate(new Date());
    $('qualityReviewAt').value = localInputDate(new Date(Date.now() + 24 * 60 * 60 * 1000));
    $('qualityCommitmentDialog').showModal();
  }

  async function submitQualityCommitment(event) {
    event.preventDefault();
    if (!activeQualityAlertId) return;
    const reviewAt = new Date($('qualityReviewAt').value);
    const objective = $('qualityObjective').value.trim();
    if (!objective) return showToast('Describe el compromiso de mejora.', true);
    if (Number.isNaN(reviewAt.getTime()) || reviewAt.getTime() <= Date.now()) return showToast('La fecha de revisión debe ser futura.', true);
    try {
      const response = await request('/api/quality-alerts/' + encodeURIComponent(activeQualityAlertId) + '/commitment', {
        method: 'POST',
        body: JSON.stringify({ reviewAt: reviewAt.toISOString(), objective, supervisor: currentSupervisor })
      });
      followups.unshift(response.followup);
      qualityAlerts = qualityAlerts.map((alert) => alert.id === activeQualityAlertId ? response.alert : alert);
      $('qualityCommitmentDialog').close();
      activeQualityAlertId = '';
      renderAll();
      renderQualityAlerts();
      const outstanding = qualityAlerts.filter((alert) => ['pending', 'unassigned'].includes(alert.status)).length;
      $('qualityBadge').textContent = outstanding > 99 ? '99+' : String(outstanding);
      $('qualityBadge').classList.toggle('hidden', outstanding === 0);
      showToast('Alerta atendida y compromiso registrado.');
    } catch (error) {
      showToast(error.message || 'No se pudo crear el compromiso.', true);
    }
  }

  function bindEvents() {
    $('supervisorButtons').addEventListener('click', (event) => {
      const button = event.target.closest('[data-supervisor]');
      if (!button) return;
      if (isDemo) enterApp(button.dataset.supervisor);
      else if (isSharedSheets) signInSharedSupervisor(button.dataset.supervisor);
      else signInSupervisor(button.dataset.supervisor);
    });
    $('switchUserBtn').addEventListener('click', async () => {
      if (!isDemo && !isSharedSheets) {
        try { await request('/api/auth/logout', { method: 'POST', body: '{}' }); } catch {}
      }
      if (qualityPollTimer) { clearInterval(qualityPollTimer); qualityPollTimer = null; }
      if (dotaSyncTimer) { clearInterval(dotaSyncTimer); dotaSyncTimer = null; }
      currentSupervisor = '';
      qualityAlerts = [];
      $('appShell').classList.add('hidden');
      $('loginScreen').classList.remove('hidden');
    });
    document.querySelectorAll('.nav-button').forEach((button) => button.addEventListener('click', () => switchView(button.dataset.view)));
    document.querySelectorAll('[data-jump-pending]').forEach((button) => button.addEventListener('click', () => { if ($('view-new').classList.contains('hidden')) switchView('new'); $('pendingSection').scrollIntoView({ behavior: 'smooth', block: 'start' }); }));
    $('supervisorSelect').addEventListener('change', renderAgentOptions);
    $('baseSelect').addEventListener('change', renderAgentOptions);
    $('pendingOwnerFilter').addEventListener('change', renderPending);
    $('reportAgent').addEventListener('change', renderReport);
    $('reportMonth').addEventListener('change', renderReport);
    $('supervisorDay').addEventListener('change', renderSupervisorDashboard);
    $('supervisorMonth').addEventListener('change', renderSupervisorDashboard);
    $('refreshSupervisorStats').addEventListener('click', renderSupervisorDashboard);
    $('refreshDotaBtn').addEventListener('click', () => refreshDotaRoster(false));
    $('refreshQualityAlerts').addEventListener('click', () => refreshQualityAlerts(false));
    $('qualityAlertList').addEventListener('click', (event) => {
      const button = event.target.closest('[data-quality-commit]');
      if (button) openQualityCommitment(button.dataset.qualityCommit);
    });
    $('qualityCommitmentForm').addEventListener('submit', submitQualityCommitment);
    $('closeQualityDialogBtn').addEventListener('click', () => $('qualityCommitmentDialog').close());
    $('cancelQualityCommitmentBtn').addEventListener('click', () => $('qualityCommitmentDialog').close());
    $('exportBtn').addEventListener('click', exportReport);
    $('pendingOverdue').addEventListener('click', (event) => {
      const button = event.target.closest('[data-review]');
      if (button) openReview(button.dataset.review);
    });
    $('pendingUpcoming').addEventListener('click', (event) => {
      const button = event.target.closest('[data-review]');
      if (button) openReview(button.dataset.review);
    });
    $('resultSelect').addEventListener('change', () => {
      const needsDiscipline = $('resultSelect').value === 'No Mejoró';
      $('disciplineWrap').classList.toggle('hidden', !needsDiscipline);
      $('disciplineSelect').required = needsDiscipline;
      if (!needsDiscipline) $('disciplineSelect').value = '';
    });
    $('closeDialogBtn').addEventListener('click', () => $('reviewDialog').close());
    $('cancelReviewBtn').addEventListener('click', () => $('reviewDialog').close());
    $('reviewForm').addEventListener('submit', submitReview);
    $('newFollowupForm').addEventListener('submit', async (event) => {
      event.preventDefault();
      const advisor = advisorById($('agentSelect').value);
      if (!advisor) return showToast('Selecciona un asesor válido.', true);
      const reminder = new Date($('reminderAt').value);
      if (Number.isNaN(reminder.getTime())) return showToast('Selecciona una fecha de revisión válida.', true);
      if (reminder.getTime() <= Date.now()) return showToast('La fecha de revisión debe ser futura.', true);
      const record = {
        id: makeId(),
        advisorId: advisor.id,
        advisorName: advisor.nombre,
        createdBy: currentSupervisor,
        advisorSupervisor: advisor.supervisor,
        supervisor: currentSupervisor,
        category: $('categorySelect').value,
        objective: $('objectiveInput').value.trim(),
        createdAt: new Date().toISOString(),
        reviewAt: reminder.toISOString(),
        result: '',
        reviewNote: '',
        discipline: '',
        reviewedAt: '',
        reviewedBy: ''
      };
      if (!record.category || !record.objective) return showToast('Completa todos los campos obligatorios.', true);
      try {
        await saveFollowup(record);
        $('newFollowupForm').reset();
        $('supervisorSelect').value = currentSupervisor;
            renderAgentOptions();
        $('registeredAt').textContent = dateTime(new Date().toISOString());
        $('reminderAt').value = localInputDate(new Date(Date.now() + 24 * 60 * 60 * 1000));
        renderAll();
        showToast('Seguimiento registrado correctamente.');
      } catch (e) {
        showToast(e.message || 'No se pudo registrar el seguimiento.', true);
      }
    });
  }

  async function init() {
    renderLogin();
    renderSupervisorOptions();
    $('reportMonth').value = monthNow();
    $('supervisorDay').value = dateKey(new Date().toISOString());
    $('supervisorMonth').value = monthNow();
    $('reminderAt').min = localInputDate(new Date());
    $('reminderAt').value = localInputDate(new Date(Date.now() + 24 * 60 * 60 * 1000));
    updateConnectionState();
    bindEvents();
    if (isSharedSheets) {
      $('appShell').classList.add('hidden');
      $('loginScreen').classList.remove('hidden');
      $('modeBanner').classList.add('hidden');
      $('loginMessage').textContent = 'Selecciona tu supervisor para conectarte al espacio compartido.';
      return;
    }

    if (isDemo) {
      try {
        await loadData();
        updateConnectionState();
        updateDotaSyncStatus(lastDotaSyncAt);
        startDotaAutoRefresh();
        $('supervisorSelect').value = SUPERVISORS[0];
        renderAgentOptions();
        renderReportAgentOptions();
        renderAll();
        $('appShell').classList.add('hidden');
        $('loginScreen').classList.remove('hidden');
      } catch (e) {
        $('agentInfo').textContent = 'No se pudo cargar la dotación. Revisa la conexión del servicio.';
        showToast('No se pudieron cargar los datos: ' + (e.message || 'error de conexión'), true);
      }
      return;
    }

    $('appShell').classList.add('hidden');
    $('loginScreen').classList.remove('hidden');
    $('modeBanner').classList.add('hidden');
    try {
      const session = await request('/api/auth/session');
      if (session && session.supervisor) {
        await loadData();
        updateConnectionState();
        updateDotaSyncStatus(lastDotaSyncAt);
        startDotaAutoRefresh();
        enterApp(session.supervisor);
        await refreshQualityAlerts(true);
        startQualityPolling();
      }
    } catch {
      $('loginMessage').textContent = 'Ingresa tu contraseña para continuar.';
    }
  }

  init();
})();