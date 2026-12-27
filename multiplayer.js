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
  const v = snap.val(), g = new T.Group(), body = man.clone(), ride = cars[0].clone();
  body.position.set(0, 0, 0); body.rotation.set(0, 0, 0); body.visible = true;
  ride.position.set(0, 0, 0); ride.rotation.set(0, 0, 0); ride.visible = true;
  g.add(body, ride, nameTag(String(v.n).slice(0, 14)));
  g.position.set(v.x, 0, v.z);
  scene.add(g);
  others.set(snap.key, { g, body, ride, v, phase: 0 });
}

async function join(user) {
  const db = firebase.database(), players = db.ref(`rooms/${room}/players`);
  mpRef = players.child(user.uid);
  const name = (user.displayName || 'Player').split(' ')[0].slice(0, 14);
  db.ref('.info/connected').on('value', s => { if (s.val()) mpRef.onDisconnect().remove(); });
  players.on('child_added', s => { if (s.key !== user.uid) addOther(s); });
  players.on('child_changed', s => { const o = others.get(s.key); if (o) o.v = s.val(); });
  players.on('child_removed', s => { const o = others.get(s.key); if (o) { scene.remove(o.g); others.delete(s.key); } });

  setInterval(() => {
    const p = car ? car.position : man.position;
    mpRef.set({
      n: name, x: +p.x.toFixed(2), z: +p.z.toFixed(2),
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
      const dx = v.x - g.position.x, dz = v.z - g.position.z;
      g.position.x += dx * k; g.position.z += dz * k;
      body.visible = !v.c; ride.visible = !!v.c;
      body.rotation.y = ride.rotation.y = v.r;
      const moving = Math.min(1, Math.hypot(dx, dz) * 2);
      o.phase += dt * 10 * moving;
      body.position.y = 0.2;
      body.children.filter(q => q.isGroup).forEach((limb, i) => {
        limb.rotation.x = Math.sin(o.phase + (i % 2) * Math.PI) * 0.7 * moving * (i > 1 ? -1 : 1);
      });
    }
    requestAnimationFrame(smooth);
  })(last);
}

window.startMultiplayer = async (button, start) => {
  if (mpRef) return start();
  if (window.FIREBASE_CONFIG.apiKey === 'PASTE') { button.textContent = 'config.js bharo pehle'; return; }
  try {
    if (!firebase.apps.length) firebase.initializeApp(window.FIREBASE_CONFIG);
    button.textContent = 'Signing in...';
    const result = await firebase.auth().signInWithPopup(new firebase.auth.GoogleAuthProvider());
    await join(result.user);
    start();
  } catch (e) {
    button.textContent = 'Failed: ' + (e.code || e.message);
  }
};
