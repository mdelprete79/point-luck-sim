// one ship from any place you like, lit as in the close-up view: node tools/qa/view.cjs <out folder> '[["ddKagero","bow",[14,3,8],[9,1,0],30,1400,800], ...]'
// each: class or carrier (~akagi is a carrier's far model), name of the picture, camera [x,y,z], looks at [x,y,z], lens in degrees, width, height. Units of 10 m (32.81 ft): x to the bow, y up from the water, z to starboard.
// nearly flat side view: ["k","side",[0,1.6,90],[0,1.6,0],3.4,2600,500]; port: z -90. ROOT=<another copy of the code> draws that copy instead.
const { chromium } = require('playwright'), path = require('path'), fs = require('fs'), HERE = path.resolve(__dirname, '../..'), ROOT = path.resolve(process.env.ROOT || HERE), T = path.resolve(path.dirname(require.resolve('three')), '..');
const [, , out, list] = process.argv; fs.mkdirSync(out, { recursive: true });
(async () => {
  const srv = await require(HERE + '/tests/serve.cjs')(ROOT), b = await chromium.launch({ executablePath: '/opt/pw-browsers/chromium', args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--ignore-gpu-blocklist'] }), p = await b.newPage(); p.on('pageerror', e => console.log('PAGEERR', e.message));
  await p.route('**/*', r => { const u = r.request().url(), m = u.match(/three@0\.160\.0\/(.*)$/); if (m) return r.fulfill({ body: fs.readFileSync(path.join(T, m[1])), contentType: 'application/javascript' }); return u.startsWith('http://localhost') ? r.continue() : r.abort(); });
  for (const [k, name, pos, at, fov, W, H] of JSON.parse(list)) { // a fresh page for each: painted decks are let go once drawn (letGo in carrier/shapes.js), and came out black in the second picture
    await p.goto(`http://localhost:${srv.address().port}/tools/shipyard.html?close&k=launch`); await p.waitForFunction(() => window.__ready, null, { timeout: 60000 });
    const png = await p.evaluate(async ([k, pos, at, fov, W, H]) => {
      const THREE = await import('three'), { RoomEnvironment } = await import('three/addons/environments/RoomEnvironment.js'), { buildShip, distantShip } = await import('../carrier/fleet.js'), { warship, CLASSES } = await import('../carrier/ships.js'), { placeSun } = await import('../carrier/sky.js');
      const R = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true }); R.setSize(W, H); R.shadowMap.enabled = true; R.shadowMap.type = THREE.PCFSoftShadowMap; R.toneMapping = THREE.ACESFilmicToneMapping; R.toneMappingExposure = 1.3;
      const sc = new THREE.Scene(), c = CLASSES[k], ship = c ? warship(c, c.jp ? 'jp' : 'm12') : k[0] === '~' ? distantShip(k.slice(1)) : buildShip(k), sun = new THREE.DirectionalLight(0xfff0d8, 3.2);
      sc.background = new THREE.Color(0x7f9db5); sc.environment = new THREE.PMREMGenerator(R).fromScene(new RoomEnvironment(), .04).texture; ship.traverse(q => { if (q.isMesh) q.castShadow = q.receiveShadow = true; });
      sun.castShadow = true; sun.shadow.mapSize.setScalar(4096); sun.shadow.bias = -.0003; placeSun(sun, ship.position, 24, ship.position); sc.add(ship, sun, sun.target, new THREE.HemisphereLight(0xeef3f7, 0x4a5a70, 1), new THREE.Mesh(new THREE.PlaneGeometry(900, 900).rotateX(-Math.PI / 2), new THREE.MeshStandardMaterial({ color: 0x1f3f5c, roughness: .5 })));
      const cam = new THREE.PerspectiveCamera(fov, W / H, .05, 900); cam.position.set(...pos); cam.lookAt(...at); R.render(sc, cam); const u = R.domElement.toDataURL(); R.dispose(); R.forceContextLoss(); return u; }, [k, pos, at, fov, W, H]);
    const f = path.join(out, name + '.png'); fs.writeFileSync(f, Buffer.from(png.split(',')[1], 'base64')); console.log(f); }
  await b.close(); srv.close();
})().catch(e => { console.log('FAILED', e.message.slice(0, 400)); process.exit(1); });
