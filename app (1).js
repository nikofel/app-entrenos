// App de entrenos · prealpha 0.1 · acceso y pantalla de inicio

const SUPABASE_URL = 'https://mxzldwqtorpnwhokkurw.supabase.co';
const SUPABASE_KEY = 'sb_publishable_su7cRiw62-gmGp-bNhYuHA_xyo8iSKJ'; // clave pública, pensada para ir en la app

const db = window.supabase.createClient(SUPABASE_URL, SUPABASE_KEY);
const root = document.getElementById('root');

// ---------- utilidades ----------

function esc(text) {
  return String(text ?? '').replace(/[&<>"']/g, (c) => (
    { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]
  ));
}

function initials(name) {
  const parts = String(name || '?').trim().split(/\s+/).slice(0, 2);
  return parts.map((p) => p[0] || '').join('').toUpperCase() || '?';
}

function friendlyError(error) {
  const text = (error && error.message) || String(error || '');
  if (/Invalid login credentials/i.test(text)) return 'Correo o contraseña incorrectos.';
  if (/already registered|already been registered/i.test(text)) return 'Ya existe una cuenta con ese correo. Prueba a iniciar sesión.';
  if (/Password should be at least/i.test(text)) return 'La contraseña debe tener al menos 6 caracteres.';
  if (/Unable to validate email|invalid format|invalid email/i.test(text)) return 'El correo no parece válido.';
  if (/rate limit/i.test(text)) return 'Demasiados intentos seguidos. Espera un minuto y vuelve a probar.';
  if (/violates foreign key/i.test(text)) return 'Ese código de entrenador no existe. Revísalo con tu entrenador.';
  if (/invalid input syntax for type uuid/i.test(text)) return 'El código de entrenador no tiene el formato correcto.';
  return 'Ha ocurrido un error: ' + text;
}

function showMessage(id, text, kind) {
  const box = document.getElementById(id);
  if (!box) return;
  box.textContent = text;
  box.className = 'msg ' + (kind || 'error');
}

function setBusy(button, busy, label) {
  button.disabled = busy;
  if (label) button.textContent = label;
}

// ---------- pantalla de acceso ----------

function renderAuth(mode) {
  const registering = mode === 'register';
  root.innerHTML = `
    <div>
      <h1>App de entrenos</h1>
      <p class="muted" style="margin-top:6px">Entrena, registra y mejora.</p>
    </div>
    <div class="tabs" role="group" aria-label="Modo de acceso">
      <button type="button" class="${registering ? 'secondary' : 'on'}" data-mode="login">Entrar</button>
      <button type="button" class="${registering ? 'on' : 'secondary'}" data-mode="register">Crear cuenta</button>
    </div>
    <form class="card" id="auth-form" novalidate>
      ${registering ? `
        <label>Nombre
          <input type="text" id="name" autocomplete="name" required>
        </label>` : ''}
      <label>Correo
        <input type="email" id="email" autocomplete="email" inputmode="email" required>
      </label>
      <label>Contraseña
        <input type="password" id="password" autocomplete="${registering ? 'new-password' : 'current-password'}" minlength="6" required>
      </label>
      ${registering ? `
        <fieldset style="border:none;padding:0;margin:0">
          <legend class="muted" style="font-size:13px;margin-bottom:6px">Soy…</legend>
          <div class="roles">
            <label><input type="radio" name="role" value="student" checked> Alumno</label>
            <label><input type="radio" name="role" value="coach"> Entrenador</label>
          </div>
        </fieldset>
        <label id="code-wrap">Código de tu entrenador (opcional)
          <input type="text" id="coach-code" autocomplete="off" placeholder="Te lo da tu entrenador">
        </label>` : ''}
      <div id="msg" class="msg hidden"></div>
      <button type="submit" class="primary" id="submit">${registering ? 'Crear cuenta' : 'Entrar'}</button>
    </form>
  `;

  root.querySelectorAll('[data-mode]').forEach((b) => {
    b.addEventListener('click', () => renderAuth(b.dataset.mode));
  });

  if (registering) {
    const wrap = document.getElementById('code-wrap');
    root.querySelectorAll('input[name=role]').forEach((r) => {
      r.addEventListener('change', () => {
        wrap.classList.toggle('hidden', r.value === 'coach' && r.checked);
      });
    });
  }

  document.getElementById('auth-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const submit = document.getElementById('submit');
    const email = document.getElementById('email').value.trim();
    const password = document.getElementById('password').value;
    if (!email || !password) return showMessage('msg', 'Escribe tu correo y tu contraseña.');
    setBusy(submit, true, 'Un momento…');
    try {
      if (registering) await handleRegister(email, password);
      else await handleLogin(email, password);
    } catch (error) {
      showMessage('msg', friendlyError(error));
      setBusy(submit, false, registering ? 'Crear cuenta' : 'Entrar');
    }
  });
}

async function handleLogin(email, password) {
  const { error } = await db.auth.signInWithPassword({ email, password });
  if (error) throw error;
  await start();
}

async function handleRegister(email, password) {
  const name = document.getElementById('name').value.trim();
  const role = document.querySelector('input[name=role]:checked').value;
  const code = (document.getElementById('coach-code').value || '').trim();
  if (!name) throw new Error('Escribe tu nombre.');

  const { data, error } = await db.auth.signUp({
    email,
    password,
    options: { data: { name, role } },
  });
  if (error) throw error;

  // Si Supabase pide confirmar el correo, todavía no hay sesión.
  if (!data.session) {
    renderAuth('login');
    showMessage('msg', 'Cuenta creada. Revisa tu correo para confirmarla y luego entra.', 'ok');
    return;
  }

  // Alumno con código: lo vinculamos a su entrenador.
  if (role === 'student' && code) {
    const { error: linkError } = await db.from('profiles').update({ coach_id: code }).eq('id', data.user.id);
    if (linkError) {
      await start();
      showMessage('home-msg', friendlyError(linkError));
      return;
    }
  }
  await start();
}

// ---------- pantalla de inicio ----------

async function loadProfile(user) {
  // El perfil lo crea la base de datos al registrarse; reintentamos un instante por si tarda.
  for (let i = 0; i < 4; i++) {
    const { data } = await db.from('profiles').select('*').eq('id', user.id).maybeSingle();
    if (data) return data;
    await new Promise((r) => setTimeout(r, 400));
  }
  return null;
}

async function renderHome(user) {
  const profile = await loadProfile(user);
  if (!profile) {
    root.innerHTML = `
      <h1>Algo ha fallado</h1>
      <p class="muted">No he encontrado tu perfil. Cierra sesión y vuelve a probar.</p>
      <button type="button" class="secondary" id="logout">Cerrar sesión</button>`;
    document.getElementById('logout').addEventListener('click', logout);
    return;
  }

  const isCoach = profile.role === 'coach';
  root.innerHTML = `
    <div class="top">
      <div>
        <h1>Hola, ${esc(profile.name || 'bienvenido')}</h1>
        <p class="muted" style="margin-top:4px">${esc(user.email)}</p>
      </div>
      <span class="pill">${isCoach ? 'Entrenador' : 'Alumno'}</span>
    </div>
    <div id="home-msg" class="msg hidden"></div>
    <div id="body"></div>
    <button type="button" class="secondary" id="logout">Cerrar sesión</button>
  `;
  document.getElementById('logout').addEventListener('click', logout);

  if (isCoach) await renderCoach(profile);
  else renderStudent(profile);
}

async function renderCoach(profile) {
  const body = document.getElementById('body');
  body.innerHTML = `
    <div class="card" style="margin-bottom:16px">
      <h2>Biblioteca de ejercicios</h2>
      <p class="muted">Busca entre los ejercicios disponibles por nombre, músculo o material.</p>
      <button type="button" class="primary" id="open-library">Abrir biblioteca</button>
    </div>
    <div class="card">
      <h2>Tu código de entrenador</h2>
      <p class="muted">Pásaselo a tus alumnos para que lo escriban al crear su cuenta.</p>
      <div class="code" id="coach-code">${esc(profile.id)}</div>
      <button type="button" class="secondary" id="copy">Copiar código</button>
    </div>
    <div class="card" style="margin-top:16px">
      <h2>Mis alumnos</h2>
      <div id="students"><p class="muted">Cargando…</p></div>
    </div>
    <p class="muted" style="margin-top:16px">Próximamente: crear planes y ver resultados.</p>
  `;

  document.getElementById('open-library').addEventListener('click', renderLibrary);

  document.getElementById('copy').addEventListener('click', async (event) => {
    try {
      await navigator.clipboard.writeText(profile.id);
      event.target.textContent = 'Copiado';
    } catch (e) {
      event.target.textContent = 'Selecciona el código y cópialo a mano';
    }
  });

  const { data, error } = await db
    .from('profiles')
    .select('id, name')
    .eq('coach_id', profile.id)
    .order('name');
  const box = document.getElementById('students');
  if (error) {
    box.innerHTML = '<p class="muted">No he podido cargar tus alumnos.</p>';
    return;
  }
  if (!data.length) {
    box.innerHTML = '<p class="muted">Todavía no tienes alumnos. Cuando se registren con tu código, aparecerán aquí.</p>';
    return;
  }
  box.innerHTML = data.map((s) => `
    <div class="row">
      <div class="avatar" aria-hidden="true">${esc(initials(s.name))}</div>
      <span>${esc(s.name || 'Sin nombre')}</span>
    </div>`).join('');
}

function renderStudent(profile) {
  const body = document.getElementById('body');
  if (profile.coach_id) {
    body.innerHTML = `
      <div class="card">
        <h2>Tu entrenador</h2>
        <p>Ya estás vinculado a tu entrenador.</p>
      </div>
      <p class="muted" style="margin-top:16px">Próximamente: tu entreno del día y el registro de series.</p>`;
    return;
  }
  body.innerHTML = `
    <form class="card" id="link-form">
      <h2>Vincúlate a tu entrenador</h2>
      <p class="muted">Escribe el código que te ha dado tu entrenador.</p>
      <label>Código
        <input type="text" id="link-code" autocomplete="off" required>
      </label>
      <button type="submit" class="primary" id="link-submit">Vincular</button>
    </form>
    <p class="muted" style="margin-top:16px">Próximamente: tu entreno del día y el registro de series.</p>`;
  document.getElementById('link-form').addEventListener('submit', async (event) => {
    event.preventDefault();
    const code = document.getElementById('link-code').value.trim();
    if (!code) return;
    const submit = document.getElementById('link-submit');
    setBusy(submit, true, 'Un momento…');
    const { error } = await db.from('profiles').update({ coach_id: code }).eq('id', profile.id);
    if (error) {
      showMessage('home-msg', friendlyError(error));
      setBusy(submit, false, 'Vincular');
      return;
    }
    await start();
  });
}

// ---------- biblioteca de ejercicios ----------

const RECORD_LABELS = {
  kg_reps: 'Kilos y repeticiones',
  reps: 'Repeticiones',
  tiempo: 'Tiempo',
  distancia: 'Distancia',
  altura: 'Altura',
  otro: 'Nota',
};
const PAGE_SIZE = 40;
let libraryCache = null;

function plain(text) {
  return String(text || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
}

async function loadLibrary() {
  if (libraryCache) return libraryCache;
  const { data, error } = await db
    .from('exercises')
    .select('id, source_id, name, block, muscle_group, other_muscles, quality, material, record_type, alt_record_type, per_side, extra_load, variant, tip, warning')
    .is('coach_id', null)
    .eq('include_beta', true)
    .order('name');
  if (error) throw error;
  libraryCache = data;
  return data;
}

function exerciseHtml(ex) {
  const record = RECORD_LABELS[ex.record_type] || ex.record_type;
  const redundant = ex.record_type === 'kg_reps' && ex.alt_record_type === 'reps';
  const alt = ex.alt_record_type && !redundant
    ? ' o ' + (RECORD_LABELS[ex.alt_record_type] || ex.alt_record_type).toLowerCase()
    : '';
  const lines = [];
  lines.push(`<p><strong>Se registra:</strong> ${esc(record)}${esc(alt)}${ex.per_side ? ' · por cada lado' : ''}${ex.extra_load ? ' · con carga extra' : ''}</p>`);
  if (ex.material && ex.material.length) lines.push(`<p><strong>Material:</strong> ${esc(ex.material.join(', '))}</p>`);
  if (ex.other_muscles && ex.other_muscles.length) lines.push(`<p><strong>También trabaja:</strong> ${esc(ex.other_muscles.join(', '))}</p>`);
  if (ex.quality && ex.quality.length) lines.push(`<p><strong>Cualidad:</strong> ${esc(ex.quality.join(', '))}</p>`);
  if (ex.variant) lines.push(`<p><strong>Variante:</strong> ${esc(ex.variant)}</p>`);
  if (ex.tip) lines.push(`<p><strong>Clave técnica:</strong> ${esc(ex.tip)}</p>`);
  if (ex.warning) lines.push(`<p class="ex-warn">${esc(ex.warning)}</p>`);
  return `
    <details class="ex">
      <summary><span class="ex-name">${esc(ex.name)}</span><span class="pill">${esc(ex.muscle_group)}</span></summary>
      <div class="ex-body">${lines.join('')}</div>
    </details>`;
}

async function renderLibrary() {
  root.innerHTML = `
    <div class="top">
      <h1>Biblioteca</h1>
      <button type="button" class="secondary" id="back" style="min-height:44px;padding:0 16px;font-size:14px">Volver</button>
    </div>
    <div class="card">
      <label>Buscar
        <input type="search" id="q" placeholder="Ej.: press banca, plancha…" autocomplete="off">
      </label>
      <div class="filters">
        <label>Músculo
          <select id="f-group"><option value="">Todos</option></select>
        </label>
        <label>Material
          <select id="f-material"><option value="">Todo</option></select>
        </label>
      </div>
      <p class="muted" id="count" aria-live="polite">Cargando…</p>
    </div>
    <div id="list"></div>
    <button type="button" class="secondary hidden" id="more">Mostrar más</button>
  `;
  document.getElementById('back').addEventListener('click', start);

  let all;
  try {
    all = await loadLibrary();
  } catch (error) {
    document.getElementById('count').textContent = 'No he podido cargar la biblioteca. ' + friendlyError(error);
    return;
  }

  const groupSelect = document.getElementById('f-group');
  const materialSelect = document.getElementById('f-material');
  const groups = [...new Set(all.map((e) => e.muscle_group))].sort((a, b) => a.localeCompare(b, 'es'));
  const materials = [...new Set(all.flatMap((e) => e.material || []))].sort((a, b) => a.localeCompare(b, 'es'));
  groupSelect.innerHTML += groups.map((g) => `<option value="${esc(g)}">${esc(g)}</option>`).join('');
  materialSelect.innerHTML += materials.map((m) => `<option value="${esc(m)}">${esc(m)}</option>`).join('');

  const searchable = all.map((e) => ({ e, text: plain(e.name + ' ' + (e.other_muscles || []).join(' ')) }));
  let shown = PAGE_SIZE;
  let filtered = [];

  function apply(reset) {
    if (reset) shown = PAGE_SIZE;
    const words = plain(document.getElementById('q').value).split(/\s+/).filter(Boolean);
    const group = groupSelect.value;
    const material = materialSelect.value;
    filtered = searchable
      .filter(({ e, text }) => (
        (!group || e.muscle_group === group) &&
        (!material || (e.material || []).includes(material)) &&
        words.every((w) => text.includes(w))
      ))
      .map(({ e }) => e);
    document.getElementById('count').textContent =
      filtered.length === 1 ? '1 ejercicio' : filtered.length + ' ejercicios';
    document.getElementById('list').innerHTML = filtered.length
      ? filtered.slice(0, shown).map(exerciseHtml).join('')
      : '<p class="muted">No hay ejercicios con esos filtros.</p>';
    document.getElementById('more').classList.toggle('hidden', filtered.length <= shown);
  }

  document.getElementById('q').addEventListener('input', () => apply(true));
  groupSelect.addEventListener('change', () => apply(true));
  materialSelect.addEventListener('change', () => apply(true));
  document.getElementById('more').addEventListener('click', () => { shown += PAGE_SIZE; apply(false); });
  apply(true);
}

async function logout() {
  await db.auth.signOut();
  renderAuth('login');
}

// ---------- arranque ----------

async function start() {
  const { data } = await db.auth.getSession();
  if (data.session) await renderHome(data.session.user);
  else renderAuth('login');
}

start();
