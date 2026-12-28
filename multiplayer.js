// Online mode: Google sign-in + Firebase Realtime Database
// Uses the game's globals: scene, cars, man, car, head, T, tex, $
let mpRef = null;
const others = new Map();
const room = (new URLSearchParams(location.search).get('room') || 'public').replace(/[^a-z0-9_-]/gi, '').slice(0, 20) || 'public';

function nameTag(text) {
  const map = tex(256, 64, g => {
    g.fillStyle = '#000a'; g.fillRect(0, 0, 256, 64);
    g.fillStyle = '#fff'; g.font = 'bold 34px system-ui'; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillText(text, 128, 34);
  });
  const s = new T.Sprite(new T.SpriteMaterial({ map }));
  s.scale.set(2.4, 0.6, 1); s.position.y = 2.6;
  return s;
}

function addOther(snap) {
  const v = snap.val(), g = new T.Group(), body = man.clone(), code = String(v.a || '10100000').split('').map(Number), ride = window.garage.ride(code);
  window.garage.dress(body, code);
  body.position.set(0, 0, 0); body.rotation.set(0, 0, 0); body.visible = true;
  ride.position.set(0, 0, 0); ride.rotation.set(0, 0, 0); ride.visible = true;
  g.add(body, ride, nameTag(String(v.n).slice(0, 14)));
  g.position.set(v.x, 0, v.z);
  scene.add(g);
  others.set(snap.key, { g, body, ride, v, phase: 0, code: v.a, buf: [{ t: performance.now(), x: v.x, z: v.z, r: v.r }] });
}

async function join(user) {
  const db = firebase.database(), players = db.ref(`rooms/${room}/players`);
  mpRef = players.child(user.uid);
  const name = (user.displayName || 'Player').split(' ')[0].slice(0, 14);
  db.ref('.info/connected').on('value', s => { if (s.val()) mpRef.onDisconnect().remove(); });
  players.on('child_added', s => { if (s.key !== user.uid) addOther(s); });
  players.on('child_changed', s => { const o = others.get(s.key); if (!o) return; if (o.code !== s.val().a) { scene.remove(o.g); others.delete(s.key); addOther(s); } else { o.v = s.val(); o.buf.push({ t: performance.now(), x: o.v.x, z: o.v.z, r: o.v.r }); if (o.buf.length > 12) o.buf.shift(); } });
  players.on('child_removed', s => { const o = others.get(s.key); if (o) { scene.remove(o.g); others.delete(s.key); } });

  setInterval(() => {
    const p = car ? car.position : man.position;
    mpRef.set({
      n: name, a: window.garage.code(), x: +p.x.toFixed(2), z: +p.z.toFixed(2),
      r: +(car ? head : man.rotation.y).toFixed(3), c: !!car,
      t: firebase.database.ServerValue.TIMESTAMP
    }).catch(e => console.warn(e.message));
  }, 100);

  let last = performance.now();
  (function smooth(now) {
    const dt = Math.min((now - last) / 1000 || 0, 0.05); last = now;
    const k = Math.min(1, dt * 10);
    for (const o of others.values()) {
      const { g, body, ride, v } = o;
      // Interpolate 150 ms in the past; if packets are late, predict a little ahead
      const b = o.buf, at = now - 150;
      while (b.length > 2 && b[1].t <= at) b.shift();
      const p0 = b[0], p1 = b[1] || b[0], span = Math.max(1, p1.t - p0.t);
      const f = Math.max(0, Math.min((at - p0.t) / span, 1 + 250 / span));
      const nx = p0.x + (p1.x - p0.x) * f, nz = p0.z + (p1.z - p0.z) * f;
      const dx = nx - g.position.x, dz = nz - g.position.z;
      g.position.x = nx; g.position.z = nz;
      body.visible = !v.c; ride.visible = !!v.c;
      body.rotation.y = ride.rotation.y = v.r;
      const moving = Math.min(1, Math.hypot(dx, dz) * 12);
      o.phase += dt * 10 * moving;
      body.position.y = 0.2;
      body.children.filter(q => q.isGroup).forEach((limb, i) => {
        limb.rotation.x = Math.sin(o.phase + (i % 2) * Math.PI) * 0.7 * moving * (i > 1 ? -1 : 1);
      });
    }
    requestAnimationFrame(smooth);
  })(last);
}

// ---- Sign-in (saved on this device), stats and ban check ----
let currentUser = null, tracking = false;
const ready = window.FIREBASE_CONFIG && window.FIREBASE_CONFIG.apiKey !== 'PASTE';
if (ready) {
  if (!firebase.apps.length) firebase.initializeApp(window.FIREBASE_CONFIG);
  firebase.auth().onAuthStateChanged(user => { currentUser = user; if (user) track(user); });
}

function track(user) {
  if (tracking) return;
  tracking = true;
  const db = firebase.database(), stamp = firebase.database.ServerValue.TIMESTAMP;
  const me_ = db.ref('users/' + user.uid);
  me_.child('first').transaction(v => v || Date.now());
  me_.update({ name: (user.displayName || 'Player').slice(0, 60), email: user.email, last: stamp,
    visits: firebase.database.ServerValue.increment(1) }).catch(e => console.warn(e.message));
  setInterval(() => {
    if (document.visibilityState !== 'visible') return;
    me_.update({ seconds: firebase.database.ServerValue.increment(30), last: stamp }).catch(e => console.warn(e.message));
  }, 30000);
  db.ref('banned/' + user.uid).on('value', s => {
    if (!s.exists()) return;
    firebase.auth().signOut().finally(() => { document.body.textContent = 'Aapka account block kar diya gaya hai.'; });
  });
}

window.startMultiplayer = async (button, start) => {
  if (!ready) { button.textContent = 'config.js bharo pehle'; return; }
  if (mpRef) return start();
  try {
    button.textContent = 'Connecting...';
    const user = currentUser || (await firebase.auth().signInWithPopup(new firebase.auth.GoogleAuthProvider())).user;
    await join(user);
    start();
  } catch (e) {
    button.textContent = 'Failed: ' + (e.code || e.message);
  }
};

// ---- Full screen ----
function goFull() {
  const el = document.documentElement, req = el.requestFullscreen || el.webkitRequestFullscreen;
  if (!req || document.fullscreenElement) return;
  Promise.resolve(req.call(el)).then(() => screen.orientation && screen.orientation.lock && screen.orientation.lock('landscape')).catch(() => {});
}
const fullBtn = document.createElement('button');
fullBtn.textContent = 'Full screen';
fullBtn.style.cssText = 'position:fixed;right:10px;bottom:6px;z-index:30;padding:6px 10px;font-size:12px';
fullBtn.onclick = goFull;
document.body.append(fullBtn);
document.addEventListener('fullscreenchange', () => { fullBtn.hidden = !!document.fullscreenElement; });
document.addEventListener('click', e => { if (e.target.textContent === 'Story mode') goFull(); });

// ---- Privacy notice shown with the menu ----
const note = document.createElement('div');
note.textContent = 'Online mode aapka Google naam, email aur playtime save karta hai.';
note.style.cssText = 'position:fixed;left:24px;bottom:4px;z-index:30;color:#fff;font-size:10px;text-shadow:0 1px 2px #000;pointer-events:none';
document.body.append(note);
setInterval(() => { note.hidden = !document.querySelector('div[style*="z-index: 20"]:not([hidden])'); }, 500);
