'use strict';
(() => {
  if (window.top !== window.self) return;
  const $ = i => document.getElementById(i);
  const TITRES = {
    depart: ['', 'Remote', 'Contrôle ton PC avec ce téléphone.\nDans Cortex Hub, ouvre Remote, puis scanne le QR code affiché.', 'Rien à installer. Le téléphone et le PC doivent être sur le même Wi-Fi.'],
    cherche: ['bat', 'Connexion au PC…', '', ''],
    attente: ['bat', 'Accepte sur le PC', 'C’est bien ton PC : le code correspond.\nIl attend ton accord.', ''],
    expire: ['gris', 'Ce code a expiré', 'Affiche un nouveau code sur le PC, puis scanne-le.', ''],
    bloque: ['err', 'PC introuvable', 'Vérifie que le téléphone est sur le même Wi-Fi que le PC, et pas en 4G ou 5G.\nUn Wi-Fi « invité », un VPN ou le pare-feu du PC peut aussi bloquer.', ''],
    faux: ['err', 'Ce n’est pas ton PC', 'L’appareil qui répond n’a pas la clé du QR code. Quelqu’un est peut-être entre vous.\nConnexion refusée, rien n’a été envoyé.', 'N’insiste pas sur ce Wi-Fi.'],
    refus: ['gris', 'Connexion refusée', 'Le PC n’a pas accepté ce téléphone.', ''],
    coupe: ['gris', 'Connexion coupée', 'Pour revenir, scanne un nouveau code sur le PC.', ''],
    inactif: ['gris', 'Connexion coupée', 'Tu ne faisais plus rien, le PC a coupé par sécurité.\nPour revenir, scanne un nouveau code.', ''],
    reseau: ['gris', 'Connexion coupée', 'Le PC a changé de réseau.\nPour revenir, scanne un nouveau code.', ''],
    perdu: ['err', 'Connexion perdue', 'Le PC ne répond plus.\nPour revenir, scanne un nouveau code.', ''],
    vieux: ['err', 'Navigateur trop ancien', 'Mets à jour ton navigateur, ou ouvre ce lien avec Chrome ou Safari.', '']
  };
  const ONGLETS = { ecran: 'ecran', pave: 'souris', clavier: 'clavier', son: 'son', btn: '' };
  const REFUS = { ecran: 'l’écran', pave: 'la souris', clavier: 'le clavier', son: 'le son' };
  const etat = { ecran: false, souris: false, clavier: false, son: false, nb: 0, ec: 0, prot: 0, l: 16, h: 9, b: [] };
  const cur = { x: .5, y: .5, v: 1 };
  const couche = matchMedia('(min-aspect-ratio:3/2) and (max-height:600px)');
  let page = 'ecran', zoom = 1, remplir = false, plein = false, lien = null, canal = null, code = null, fini = true, verrou = null, essai = 0;

  const affiche = (nom, bouton) => {
    const [d, t, p, n] = TITRES[nom];
    $('app').hidden = true;
    $('message').hidden = false;
    $('point').hidden = !d;
    $('point').className = 'dot ' + d;
    $('titre').textContent = t;
    $('texte').textContent = p;
    $('note').textContent = n;
    $('encore').hidden = !bouton;
  };
  let minuteur;
  const bulle = t => {
    const b = $('bulle');
    b.textContent = t;
    b.hidden = false;
    clearTimeout(minuteur);
    minuteur = setTimeout(() => { b.hidden = true; }, 1800);
  };
  const envoie = m => {
    if (!canal || canal.readyState !== 'open' || canal.bufferedAmount > 200000) return;
    canal.send(JSON.stringify(m));
  };

  const lireCode = () => {
    const h = location.hash.slice(1);
    if (h) history.replaceState(null, '', location.pathname);
    if (!/^[\w-]{106}$/.test(h)) return null;
    try {
      const o = Uint8Array.from(atob(h.replace(/-/g, '+').replace(/_/g, '/')), c => c.charCodeAt(0));
      const hex = (a, b) => [...o.slice(a, b)].map(x => x.toString(16).padStart(2, '0')).join('').toUpperCase();
      const local = o[1] === 10 || (o[1] === 172 && o[2] > 15 && o[2] < 32) || (o[1] === 192 && o[2] === 168) || (o[1] === 169 && o[2] === 254);
      if (o.length !== 79 || o[0] !== 1 || !local) return null;
      return { ip: o.slice(1, 5).join('.'), port: o[5] * 256 + o[6], cle: hex(7, 39), nom: hex(39, 43), mot: hex(43, 59), secret: hex(59, 75), quand: new DataView(o.buffer).getUint32(75) };
    } catch { return null; }
  };

  const appareil = () => {
    const u = navigator.userAgent;
    const n = /iPhone/.test(u) ? 'iphone' : /iPad/.test(u) || (/Macintosh/.test(u) && navigator.maxTouchPoints > 1) ? 'ipad' : /Android/.test(u) ? 'android' : 'autre';
    const b = /SamsungBrowser/.test(u) ? 'samsung' : /EdgA?\//.test(u) ? 'edge' : /Firefox|FxiOS/.test(u) ? 'firefox' : /Chrome|CriOS/.test(u) ? 'chrome' : /Safari/.test(u) ? 'safari' : 'autre';
    return { n, b };
  };

  const fermer = (nom, bouton) => {
    if (fini) return;
    fini = true;
    quitterPlein();
    if (verrou) { verrou.release().catch(() => { }); verrou = null; }
    const l = lien;
    lien = canal = null;
    if (l) setTimeout(() => l.close(), 150);
    $('video').srcObject = null;
    if (!bouton) code = null;
    affiche(nom, bouton);
  };

  const connecter = async () => {
    if (!window.RTCPeerConnection || !window.PointerEvent) { affiche('vieux'); return; }
    if (Date.now() / 1000 - code.quand > 150) { code = null; affiche('expire'); return; }
    fini = false;
    affiche('cherche');
    const moi = ++essai, encours = () => moi === essai && !fini;
    let vu = false, type = 0, entre = false;
    const pc = lien = new RTCPeerConnection({ bundlePolicy: 'max-bundle' });
    const perdu = () => {
      if (!encours()) return;
      if (entre) fermer('perdu');
      else if (vu) fermer('faux');
      else fermer('bloque', true);
    };
    setTimeout(() => { if (encours() && !entre) perdu(); }, 12000);
    pc.oniceconnectionstatechange = () => {
      if (['connected', 'completed'].includes(pc.iceConnectionState)) vu = true;
      if (pc.iceConnectionState === 'failed') perdu();
    };
    pc.onconnectionstatechange = () => { if (['failed', 'closed'].includes(pc.connectionState)) perdu(); };
    pc.ontrack = e => {
      $('video').srcObject = e.streams[0] || new MediaStream([e.track]);
      $('video').play().catch(() => { });
    };
    const recepteur = pc.addTransceiver('video', { direction: 'recvonly' }).receiver;
    try { recepteur.jitterBufferTarget = 0; } catch { }
    const c = canal = pc.createDataChannel('remote');
    c.onopen = () => {
      if (!encours()) return;
      entre = true;
      c.send(JSON.stringify({ t: 's', s: code.secret, h: type, ...appareil() }));
      code = null;
    };
    c.onclose = () => { if (encours()) fermer('perdu'); };
    c.onmessage = e => { if (encours() && typeof e.data === 'string') recu(JSON.parse(e.data)); };
    try {
      const offre = await pc.createOffer();
      await pc.setLocalDescription(offre);
      const formats = [...offre.sdp.matchAll(/a=fmtp:(\d+) (.*packetization-mode=1.*)/g)].filter(m => new RegExp(`a=rtpmap:${m[1]} H264/`).test(offre.sdp));
      const f = ['64', '4d', '42e0', '42'].map(x => formats.find(m => m[2].includes('profile-level-id=' + x))).find(Boolean) || formats[0];
      type = f ? +f[1] : 0;
      const mids = [...offre.sdp.matchAll(/a=mid:(\S+)/g)].map(m => m[1]);
      const commun = [`c=IN IP4 ${code.ip}`, `a=candidate:1 1 udp 2130706431 ${code.ip} ${code.port} typ host`, 'a=end-of-candidates', `a=ice-ufrag:${code.nom}`, `a=ice-pwd:${code.mot}`, `a=fingerprint:sha-256 ${code.cle.match(/../g).join(':')}`, 'a=setup:passive'];
      const autre = (offre.sdp.match(/m=video \d+ \S+ (\d+)/) || [])[1];
      const video = f
        ? [`m=video ${code.port} UDP/TLS/RTP/SAVPF ${f[1]}`, ...commun, `a=mid:${mids[0]}`, 'a=sendonly', 'a=rtcp-mux', `a=rtpmap:${f[1]} H264/90000`, `a=fmtp:${f[1]} ${f[2].trim()}`, `a=rtcp-fb:${f[1]} nack`, `a=rtcp-fb:${f[1]} nack pli`, 'a=msid:pc ecran', 'a=ssrc:19088743 cname:pc']
        : [`m=video 0 UDP/TLS/RTP/SAVPF ${autre}`, `c=IN IP4 ${code.ip}`, `a=mid:${mids[0]}`, 'a=inactive'];
      const sdp = ['v=0', 'o=- 1 1 IN IP4 127.0.0.1', 's=-', 't=0 0', 'a=ice-lite', `a=group:BUNDLE ${(f ? mids : mids.slice(1)).join(' ')}`, ...video, `m=application ${code.port} UDP/DTLS/SCTP webrtc-datachannel`, ...commun, `a=mid:${mids[1]}`, 'a=sctp-port:5000', 'a=max-message-size:16000', ''].join('\r\n');
      if (encours()) await pc.setRemoteDescription({ type: 'answer', sdp });
      if (!f) $('attente').textContent = 'Ce navigateur ne peut pas lire l’image. Essaie avec Chrome ou Safari.';
    } catch { if (encours()) fermer('vieux'); }
  };

  const recu = m => {
    if (m.t === 'attente') affiche('attente');
    else if (m.t === 'fin') fermer({ refus: 'refus', expire: 'expire', inactif: 'inactif', reseau: 'reseau' }[m.r] || 'coupe');
    else if (m.t === 'va') figer(m);
    else if (m.t === 'vu') { if (fige) { fige.h = m.h; fige.voir(); } }
    else if (m.t === 'cur') { cur.x = m.x; cur.y = m.y; cur.v = m.v; if (!image && !fige) image = requestAnimationFrame(placer); }
    else if (m.t === 'etat') {
      const debut = $('app').hidden;
      if (m.ec !== etat.ec && !fige) zoom = 1;
      if (m.prot === 2 && etat.prot !== 2) bulle('Fenêtre en administrateur : réponds sur le PC');
      Object.assign(etat, m);
      $('message').hidden = true;
      $('app').hidden = false;
      if (debut) { eveiller(); regardeAvant = null; aller('ecran'); } else dessiner();
    }
  };

  const eveiller = async () => { try { verrou = await navigator.wakeLock.request('screen'); } catch { } };
  let regardeAvant = null;
  const regarder = () => {
    const o = !document.hidden && etat.ecran && (page === 'ecran' || (page === 'pave' && etat.souris)) ? 1 : 0;
    if (o === regardeAvant) return;
    regardeAvant = o;
    envoie({ t: 'a', o });
    if (!o) $('attente').hidden = false;
  };
  document.addEventListener('visibilitychange', () => { if (fini || $('app').hidden) return; relacher(); regarder(); if (!document.hidden) eveiller(); });
  $('video').addEventListener('playing', () => { $('attente').hidden = true; });
  $('video').addEventListener('timeupdate', () => { if (regardeAvant) $('attente').hidden = true; });
  $('video').addEventListener('resize', () => placer());

  const aller = p => { relacher(); vider(); zoom = 1; page = p; fermerSaisie(); dessiner(); };
  const dessiner = () => {
    const droit = ONGLETS[page], permis = !droit || etat[droit];
    for (const b of $('onglets').children) {
      const p = b.dataset.p, d = ONGLETS[p];
      b.classList.toggle('on', p === page);
      b.classList.toggle('non', !!d && !etat[d]);
      if (p === page) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current');
    }
    for (const p of [...Object.keys(ONGLETS), 'non']) $('p-' + p).classList.toggle('on', p === (permis ? page : 'non'));
    if (!permis) { $('non').textContent = `Le PC n’autorise pas ${REFUS[page]}.`; }
    const liste = $('ecrans');
    liste.hidden = etat.nb < 2;
    liste.replaceChildren(...Array.from({ length: etat.nb }, (_, n) => {
      const b = document.createElement('button');
      b.textContent = `Écran ${n + 1}`;
      b.className = n === etat.ec ? 'on' : '';
      b.setAttribute('aria-pressed', n === etat.ec);
      b.onclick = () => envoie({ t: 'e', e: n });
      return b;
    }));
    $('aide').textContent = etat.souris ? 'Glisse pour bouger le curseur, touche pour cliquer. Deux doigts : toucher pour le clic droit, glisser pour défiler, écarter pour zoomer.' : 'Le PC n’autorise pas la souris.';
    const grille = $('boutons');
    grille.replaceChildren(...etat.b.map(x => {
      const b = document.createElement('button');
      b.textContent = x.n;
      b.onclick = () => { envoie({ t: 'b', i: x.i }); bulle(x.n); };
      return b;
    }));
    $('sansbtn').hidden = etat.b.length > 0;
    if (document.activeElement !== $('volume') || !glisseSon) $('volume').value = etat.vol;
    $('niveau').textContent = etat.muet ? 'coupé' : etat.vol + ' %';
    $('muet').textContent = etat.muet ? 'Remettre le son' : 'Couper le son';
    $('app').dataset.page = permis ? page : '';
    document.body.classList.toggle('remplir', remplir && page === 'ecran' && permis);
    marque('o-rem', remplir);
    marque('plein', plein);
    $('o-ecr').hidden = etat.nb < 2;
    $('o-num').textContent = `Écran ${etat.ec + 1}`;
    $('o-clav').hidden = !etat.clavier;
    if (!etat.clavier) fermerSaisie();
    $('protege').hidden = etat.prot !== 1;
    const ici = page === 'pave' ? $('petit') : $('p-ecran');
    if ($('scene').parentElement !== ici) { if (page === 'pave') ici.append($('scene')); else if (page === 'ecran') ici.insertBefore($('scene'), $('aide')); $('video').play().catch(() => { }); }
    $('petit').hidden = !etat.ecran;
    regarder();
    placer();
  };

  let image = 0;
  let fige = null;
  const degeler = anime => {
    const f = fige;
    if (!f) return;
    fige = null;
    clearTimeout(f.fin);
    placer();
    const a = $('ancien'), s = $('scene'), duree = anime && !matchMedia('(prefers-reduced-motion:reduce)').matches ? 240 : 0;
    a.querySelector('.cur')?.remove();
    if (!duree) { a.hidden = true; return; }
    const x = f.x * s.clientWidth, y = f.y * s.clientHeight, o = { duration: duree, easing: 'cubic-bezier(.25,.8,.3,1)' };
    $('bureau').animate([{ translate: `${x}px ${y}px` }, { translate: '0 0' }], o);
    a.animate([{ translate: '0 0' }, { translate: `${-x}px ${-y}px` }], o).onfinish = () => { a.hidden = true; };
  };
  const figer = m => {
    degeler(false);
    const v = $('video'), s = $('scene'), a = $('ancien'), W = s.clientWidth, H = s.clientHeight;
    for (const x of [a, $('bureau')]) for (const n of x.getAnimations()) n.cancel();
    a.hidden = true;
    if (!W || !H || !v.videoWidth || !$('attente').hidden) return;
    const c = a.querySelector('canvas'), r = Math.min(2, devicePixelRatio), p = s.getBoundingClientRect(), q = v.getBoundingClientRect(), k = $('curseur').getBoundingClientRect();
    c.width = W * r;
    c.height = H * r;
    c.getContext('2d').drawImage(v, (q.left - p.left) * r, (q.top - p.top) * r, q.width * r, q.height * r);
    const n = $('curseur').cloneNode(true);
    n.removeAttribute('id');
    n.style.transform = `translate(${k.left - p.left}px,${k.top - p.top}px) scale(${page === 'pave' ? .7 : 1})`;
    a.append(n);
    a.hidden = false;
    const f = fige = { x: m.x, y: m.y, h: null, vue: null, voir: () => { if (fige === f && f.h !== null && f.vue !== null && (f.vue - f.h | 0) >= 0) degeler(true); } };
    f.fin = setTimeout(() => { if (fige === f) degeler(true); }, 700);
    if (!v.requestVideoFrameCallback) return;
    const image = (_, d) => {
      if (fige !== f) return;
      f.vue = d.rtpTimestamp ?? f.h;
      f.voir();
      v.requestVideoFrameCallback(image);
    };
    v.requestVideoFrameCallback(image);
  };
  const placer = () => {
    image = 0;
    if (fige) return;
    const s = $('scene'), v = $('video');
    const l = v.videoWidth || etat.l, h = v.videoHeight || etat.h;
    if (couche.matches && page === 'ecran') s.style.height = '';
    else {
      const reste = page === 'pave' ? 1e9 : Math.max(120, $('p-ecran').clientHeight - 130);
      s.style.height = Math.min(s.parentElement.clientWidth * h / l, reste) + 'px';
    }
    const W = s.clientWidth, H = s.clientHeight;
    if (!W || !H) return;
    const base = couche.matches && remplir && page === 'ecran' ? Math.max(W / l, H / h) : Math.min(W / l, H / h);
    const w = l * base * zoom, k = h * base * zoom;
    const X = w <= W ? (W - w) / 2 : -(w - W) * cur.x, Y = k <= H ? (H - k) / 2 : -(k - H) * cur.y;
    const b = $('bureau');
    b.style.width = l * base + 'px';
    b.style.height = h * base + 'px';
    b.style.transform = `translate(${X}px,${Y}px) scale(${zoom})`;
    const c = $('curseur');
    c.style.visibility = cur.v && etat.prot !== 1 ? '' : 'hidden';
    c.style.transform = `translate(${l * base * cur.x}px,${h * base * cur.y}px) scale(${(page === 'pave' ? .7 : 1) / zoom}) translate(-3px,-1.5px)`;
  };
  addEventListener('resize', placer);

  const doigts = new Map();
  let geste = null, dernier = 0, tient = false, bouton = null, mx = 0, my = 0, wx = 0, wy = 0, trame = 0;
  const pousse = () => {
    trame = 0;
    if (mx || my) { envoie({ t: 'm', x: +mx.toFixed(2), y: +my.toFixed(2) }); mx = my = 0; }
    const x = Math.trunc(wx), y = Math.trunc(wy);
    if (x || y) { envoie({ t: 'w', x, y }); wx -= x; wy -= y; }
  };
  const bientot = () => { if (!trame) trame = requestAnimationFrame(pousse); };
  const attraper = () => { tient = true; envoie({ t: 'c', b: 0, d: 3 }); navigator.vibrate?.(12); };
  const relacher = () => { doigts.clear(); geste = null; if (bouton !== null) { envoie({ t: 'c', b: bouton, d: 2 }); bouton = null; } if (tient) { tient = false; envoie({ t: 'c', b: 0, d: 2 }); } };
  const vitesse = () => {
    const w = page === 'pave' ? 260 : Math.max(200, $('bureau').clientWidth);
    return Math.min(8, etat.l / w) * (page === 'pave' ? .55 : 1) / zoom;
  };
  const milieu = () => { const l = [...doigts.values()]; return { x: (l[0].x + l[1].x) / 2, y: (l[0].y + l[1].y) / 2, e: Math.hypot(l[0].x - l[1].x, l[0].y - l[1].y) }; };
  const surface = z => {
    z.addEventListener('pointerdown', e => {
      if (!etat.souris || e.button || doigts.size > 1) return;
      z.setPointerCapture(e.pointerId);
      doigts.set(e.pointerId, { x: e.clientX, y: e.clientY });
      if (doigts.size === 1) {
        geste = { n: 1, d: 0, t: performance.now(), double: performance.now() - dernier < 300 };
        if (geste.double) geste.minut = setTimeout(() => { if (geste && geste.n === 1 && !tient) attraper(); }, 180);
      } else if (geste) {
        clearTimeout(geste.minut);
        if (tient) { tient = false; envoie({ t: 'c', b: 0, d: 2 }); }
        Object.assign(geste, { n: 2, d: 0, t: performance.now(), m: milieu(), z: zoom, quoi: '' });
        geste.e0 = geste.m.e;
      }
    });
    z.addEventListener('pointermove', e => {
      const p = doigts.get(e.pointerId);
      if (!p || !geste) return;
      const dx = e.clientX - p.x, dy = e.clientY - p.y;
      p.x = e.clientX;
      p.y = e.clientY;
      if (geste.n === 1) {
        geste.d += Math.hypot(dx, dy);
        if (geste.d < 6) return;
        if (geste.double && !tient) { clearTimeout(geste.minut); attraper(); }
        const k = vitesse();
        mx += dx * k;
        my += dy * k;
        bientot();
      } else if (doigts.size === 2) {
        const m = milieu(), d = Math.hypot(m.x - geste.m.x, m.y - geste.m.y), c = Math.abs(m.e - geste.e0);
        geste.d = Math.max(geste.d, d, c);
        if (!geste.quoi && geste.d > 14) geste.quoi = c > d && page === 'ecran' ? 'zoom' : 'defile';
        if (geste.quoi === 'zoom') { zoom = Math.min(5, Math.max(1, geste.z * m.e / Math.max(20, geste.e0))); placer(); }
        else if (geste.quoi === 'defile') { wy += dy * 2.2; wx -= dx * 2.2; bientot(); }
      }
    });
    const fin = e => {
      if (!doigts.delete(e.pointerId) || !geste) return;
      clearTimeout(geste.minut);
      const g = geste, court = performance.now() - g.t < 350 && e.type === 'pointerup';
      if (g.n === 1) {
        pousse();
        if (tient) { tient = false; envoie({ t: 'c', b: 0, d: 2 }); if (g.d < 6 && court) envoie({ t: 'c', b: 0, d: 0 }); dernier = 0; }
        else if (g.d < 6 && court) { envoie({ t: 'c', b: 0, d: 0 }); dernier = performance.now(); vider(); }
      } else if (doigts.size === 0 && g.d <= 14 && court) { envoie({ t: 'c', b: 1, d: 0 }); vider(); }
      if (doigts.size === 0) geste = null;
    };
    z.addEventListener('pointerup', fin);
    z.addEventListener('pointercancel', fin);
    z.addEventListener('contextmenu', e => e.preventDefault());
  };
  surface($('scene'));
  surface($('pave'));
  for (const [id, b] of [['gauche', 0], ['droit', 1]]) {
    const z = $(id);
    z.addEventListener('pointerdown', e => {
      if (e.button || bouton !== null || tient) return;
      z.setPointerCapture(e.pointerId);
      bouton = b;
      envoie({ t: 'c', b, d: 1 });
    });
    const fin = () => { if (bouton !== b) return; pousse(); bouton = null; envoie({ t: 'c', b, d: 2 }); };
    z.addEventListener('pointerup', fin);
    z.addEventListener('pointercancel', fin);
    z.addEventListener('contextmenu', e => e.preventDefault());
    z.onclick = e => { if (!e.detail) envoie({ t: 'c', b, d: 0 }); };
  }

  let droite = true;
  try { droite = localStorage.getItem('pave') !== 'gauche'; } catch { }
  const cotes = () => { $('p-pave').classList.toggle('droite', droite); $('o-cote').setAttribute('aria-label', `Mettre le pavé à ${droite ? 'gauche' : 'droite'}`); };
  $('o-cote').onclick = () => { droite = !droite; try { localStorage.setItem('pave', droite ? 'droite' : 'gauche'); } catch { } cotes(); };
  cotes();

  const mods = new Set();
  const champs = [$('ecrit'), $('ecrit2')];
  const vider = () => { for (const c of champs) { c.value = ''; c.avant = ''; } };
  const lacherMods = () => { mods.clear(); for (const b of $('touches').children) if (b.dataset.m) { b.classList.remove('on'); b.setAttribute('aria-pressed', 'false'); } };
  const ecrire = c => {
    const a = [...c.avant], n = [...c.value];
    if (mods.size && n.length > a.length) {
      const l = n.find((x, i) => x !== a[i]);
      envoie({ t: 'k', k: l === ' ' ? 'Espace' : l === '\n' ? 'Entree' : l, m: [...mods] });
      bulle([...mods, l].join(' + '));
      lacherMods();
      c.value = c.avant;
      return;
    }
    let i = 0;
    while (i < a.length && i < n.length && a[i] === n[i]) i++;
    if (a.length > i) envoie({ t: 'k', k: 'Effacer', n: a.length - i });
    for (let t = n.slice(i).join(''); t; t = t.slice(1500)) envoie({ t: 'x', v: t.slice(0, 1500) });
    c.avant = c.value;
  };
  for (const c of champs) {
    c.avant = '';
    c.addEventListener('input', () => ecrire(c));
    c.addEventListener('keydown', e => {
      if (e.key === 'Backspace' && !c.value) envoie({ t: 'k', k: 'Effacer' });
      if (e.key === 'Enter' && c.tagName === 'INPUT') { e.preventDefault(); envoie({ t: 'k', k: 'Entree' }); vider(); }
    });
  }
  for (const [n, k] of [['Ctrl'], ['Alt'], ['Maj'], ['Win'], ['Échap', 'Echap'], ['Tab', 'Tab'], ['↑', 'Haut', 'Haut'], ['Entrée', 'Entree'], ['Effacer', 'Effacer'], ['←', 'Gauche', 'Gauche'], ['↓', 'Bas', 'Bas'], ['→', 'Droite', 'Droite']]) {
    const b = document.createElement('button');
    b.textContent = n;
    if (!k) { b.dataset.m = n; b.setAttribute('aria-pressed', 'false'); } else b.setAttribute('aria-label', k === 'Echap' || k === 'Entree' ? n : k);
    b.onclick = () => {
      if (!k) {
        if (mods.has(n)) mods.delete(n); else mods.add(n);
        b.classList.toggle('on', mods.has(n));
        b.setAttribute('aria-pressed', mods.has(n));
        return;
      }
      envoie({ t: 'k', k, m: [...mods] });
      if (k === 'Effacer' && !mods.size && $('ecrit').value) { $('ecrit').value = [...$('ecrit').value].slice(0, -1).join(''); $('ecrit').avant = $('ecrit').value; } else vider();
      lacherMods();
    };
    $('touches').append(b);
  }

  let glisseSon = false, prochain = 0;
  $('volume').addEventListener('input', () => {
    glisseSon = true;
    etat.vol = +$('volume').value;
    $('niveau').textContent = etat.vol + ' %';
    if (prochain) return;
    prochain = setTimeout(() => { prochain = 0; envoie({ t: 'v', v: etat.vol }); }, 60);
  });
  $('volume').addEventListener('change', () => { setTimeout(() => { glisseSon = false; }, 1500); });
  $('muet').onclick = () => { envoie({ t: 'q', k: 'Muet' }); etat.muet = !etat.muet; dessiner(); };
  for (const b of document.querySelectorAll('[data-q]')) b.onclick = () => envoie({ t: 'q', k: b.dataset.q });
  for (const b of $('onglets').children) b.onclick = () => aller(b.dataset.p);

  const entrerPlein = async () => {
    plein = true;
    dessiner();
    try {
      await document.documentElement.requestFullscreen({ navigationUI: 'hide' });
      await screen.orientation.lock('landscape');
    } catch {
      if (!document.fullscreenElement) { plein = false; dessiner(); }
      if (!couche.matches) bulle('Tourne le téléphone');
      else if (!plein) bulle('Ce navigateur ne permet pas le plein écran');
    }
  };
  const quitterPlein = () => {
    if (!plein) return;
    plein = false;
    try { screen.orientation.unlock(); } catch { }
    if (document.fullscreenElement) document.exitFullscreen().catch(() => { });
    dessiner();
  };
  $('plein').onclick = () => { if (plein) quitterPlein(); else entrerPlein(); };
  document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement) quitterPlein(); placer(); });
  couche.addEventListener('change', () => { zoom = 1; if (!couche.matches) fermerSaisie(); dessiner(); });
  const marque = (id, v) => { $(id).classList.toggle('on', v); $(id).setAttribute('aria-pressed', v); };
  const fermerSaisie = () => { $('ecrit2').hidden = true; marque('o-clav', false); };
  $('o-ecr').onclick = () => envoie({ t: 'e', e: (etat.ec + 1) % etat.nb });
  $('o-rem').onclick = () => { remplir = !remplir; zoom = 1; dessiner(); };
  $('o-clav').onclick = () => {
    const ouvre = $('ecrit2').hidden;
    $('ecrit2').hidden = !ouvre;
    marque('o-clav', ouvre);
    vider();
    if (ouvre) $('ecrit2').focus();
  };

  $('couper').onclick = () => { envoie({ t: 'f' }); fermer('coupe'); };
  $('encore').onclick = () => { if (code) connecter(); };
  addEventListener('pagehide', () => { envoie({ t: 'f' }); if (lien) lien.close(); });
  const ouvrir = () => {
    const c = lireCode();
    if (!c) return false;
    if (!fini) { envoie({ t: 'f' }); fermer('coupe'); }
    code = c;
    connecter();
    return true;
  };
  addEventListener('hashchange', ouvrir);
  setInterval(() => { if (!fini) envoie({ t: 'p' }); }, 3000);
  if (!ouvrir()) affiche('depart');
  if ('serviceWorker' in navigator && isSecureContext) navigator.serviceWorker.register('sw.js').catch(() => { });
})();
