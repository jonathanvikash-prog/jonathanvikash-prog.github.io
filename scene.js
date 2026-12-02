/* =========================================================
   Hero scene — autonomous systems sorting cell
   ---------------------------------------------------------
   A tiny flat-shaded 3D renderer on <canvas> (no libraries):
   conveyor → vision gantry (detections) → 4-axis robot arm
   (closed-form inverse kinematics, rotating wrist) → three
   staging bays: humanoid robots, UAV drones and ordnance.
   ========================================================= */

(function () {

    "use strict";

    const canvas = document.querySelector("[data-scene]");

    if (!canvas || !canvas.getContext) {
        return;
    }

    const ctx = canvas.getContext("2d", { alpha: true });
    const hero = canvas.closest("[data-hero]") || canvas.parentElement;
    const reduceMotion = window.matchMedia("(prefers-reduced-motion: reduce)").matches;

    const hud = {
        vision: document.querySelector('[data-hud="vision"]'),
        humanoid: document.querySelector('[data-hud="humanoid"]'),
        drone: document.querySelector('[data-hud="drone"]'),
        weapon: document.querySelector('[data-hud="weapon"]'),
        cycle: document.querySelector('[data-hud="cycle"]'),
        blocked: document.querySelector('[data-hud="blocked"]'),
        alerts: document.querySelector('[data-hud="alerts"]')
    };


    /* ---------------------------------------------------------
       Vector / matrix helpers (3×4 affine, row-major)
       --------------------------------------------------------- */

    const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
    const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
    const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
    const normalize = (v) => {
        const l = Math.hypot(v[0], v[1], v[2]) || 1;
        return [v[0] / l, v[1] / l, v[2] / l];
    };
    const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
    const lerp = (a, b, t) => a + (b - a) * t;
    const wrap = (a) => Math.atan2(Math.sin(a), Math.cos(a));
    const ease = (t) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
    const rand = (a, b) => a + Math.random() * (b - a);

    const T = (x, y, z) => [1, 0, 0, x, 0, 1, 0, y, 0, 0, 1, z];
    const RY = (a) => { const c = Math.cos(a), s = Math.sin(a); return [c, 0, s, 0, 0, 1, 0, 0, -s, 0, c, 0]; };
    const RZ = (a) => { const c = Math.cos(a), s = Math.sin(a); return [c, -s, 0, 0, s, c, 0, 0, 0, 0, 1, 0]; };
    const RX = (a) => { const c = Math.cos(a), s = Math.sin(a); return [1, 0, 0, 0, 0, c, -s, 0, 0, s, c, 0]; };

    function mul(a, b) {
        return [
            a[0] * b[0] + a[1] * b[4] + a[2] * b[8],
            a[0] * b[1] + a[1] * b[5] + a[2] * b[9],
            a[0] * b[2] + a[1] * b[6] + a[2] * b[10],
            a[0] * b[3] + a[1] * b[7] + a[2] * b[11] + a[3],
            a[4] * b[0] + a[5] * b[4] + a[6] * b[8],
            a[4] * b[1] + a[5] * b[5] + a[6] * b[9],
            a[4] * b[2] + a[5] * b[6] + a[6] * b[10],
            a[4] * b[3] + a[5] * b[7] + a[6] * b[11] + a[7],
            a[8] * b[0] + a[9] * b[4] + a[10] * b[8],
            a[8] * b[1] + a[9] * b[5] + a[10] * b[9],
            a[8] * b[2] + a[9] * b[6] + a[10] * b[10],
            a[8] * b[3] + a[9] * b[7] + a[10] * b[11] + a[11]
        ];
    }

    const apply = (m, p) => [
        m[0] * p[0] + m[1] * p[1] + m[2] * p[2] + m[3],
        m[4] * p[0] + m[5] * p[1] + m[6] * p[2] + m[7],
        m[8] * p[0] + m[9] * p[1] + m[10] * p[2] + m[11]
    ];

    const applyDir = (m, d) => [
        m[0] * d[0] + m[1] * d[1] + m[2] * d[2],
        m[4] * d[0] + m[5] * d[1] + m[6] * d[2],
        m[8] * d[0] + m[9] * d[1] + m[10] * d[2]
    ];


    /* ---------------------------------------------------------
       Mesh builders
       Face flags: alpha (translucent), both (double-sided, flat),
       e (emissive: drawn at full colour, never shaded)
       --------------------------------------------------------- */

    function makeMesh(verts, faceList) {
        return {
            v: verts,
            f: faceList.map(function (face) {
                const a = verts[face.i[0]];
                const b = verts[face.i[1]];
                const c = verts[face.i[2]];
                return Object.assign({}, face, { n: normalize(cross(sub(b, a), sub(c, a))) });
            })
        };
    }

    /* Axis-aligned box. skip: faces to omit ("top", "bottom", "front", "back", "left", "right") */
    function box(x0, y0, z0, x1, y1, z1, color, skip, extra) {
        const v = [
            [x0, y0, z0], [x1, y0, z0], [x1, y1, z0], [x0, y1, z0],
            [x0, y0, z1], [x1, y0, z1], [x1, y1, z1], [x0, y1, z1]
        ];
        const all = {
            back: [0, 3, 2, 1],
            front: [4, 5, 6, 7],
            bottom: [0, 1, 5, 4],
            top: [3, 7, 6, 2],
            left: [0, 4, 7, 3],
            right: [1, 2, 6, 5]
        };
        const faces = [];
        Object.keys(all).forEach(function (key) {
            if (!skip || skip.indexOf(key) === -1) {
                faces.push(Object.assign({ i: all[key], c: color }, extra || {}));
            }
        });
        return makeMesh(v, faces);
    }

    /* Frustum along Y from y0 (radius r0) to y1 (radius r1) */
    function frustum(r0, r1, y0, y1, n, color, opts) {
        const o = opts || {};
        const flags = {};
        ["e", "alpha", "both"].forEach((k) => { if (o[k] !== undefined) { flags[k] = o[k]; } });
        const v = [];
        for (let k = 0; k < n; k++) {
            const a = (k / n) * Math.PI * 2 + (o.phase || 0);
            v.push([Math.cos(a) * r0, y0, Math.sin(a) * r0]);
        }
        for (let k = 0; k < n; k++) {
            const a = (k / n) * Math.PI * 2 + (o.phase || 0);
            v.push([Math.cos(a) * r1, y1, Math.sin(a) * r1]);
        }
        const faces = [];
        for (let k = 0; k < n; k++) {
            const k2 = (k + 1) % n;
            faces.push(Object.assign({ i: [k, n + k, n + k2, k2], c: color }, flags));
        }
        if (o.capBottom !== false && r0 > 0.01) {
            const ring = [];
            for (let k = 0; k < n; k++) { ring.push(k); }
            faces.push(Object.assign({ i: ring, c: o.capColor || color }, flags));
        }
        if (o.capTop !== false && r1 > 0.01) {
            const ring = [];
            for (let k = n - 1; k >= 0; k--) { ring.push(n + k); }
            faces.push(Object.assign({ i: ring, c: o.capColor || color }, flags));
        }
        return makeMesh(v, faces);
    }

    function bake(mesh, m) {
        return {
            v: mesh.v.map((p) => apply(m, p)),
            f: mesh.f.map((f) => Object.assign({}, f, { n: normalize(applyDir(m, f.n)) }))
        };
    }

    function merge(list) {
        const v = [];
        const f = [];
        list.forEach(function (mesh) {
            const offset = v.length;
            mesh.v.forEach((p) => v.push(p));
            mesh.f.forEach((face) => f.push(Object.assign({}, face, { i: face.i.map((i) => i + offset) })));
        });
        return { v: v, f: f };
    }

    function quad(points, color, extra) {
        return makeMesh(points, [Object.assign({ i: [0, 1, 2, 3], c: color }, extra || {})]);
    }

    function extents(mesh) {
        let minX = Infinity, maxX = -Infinity, minY = Infinity;
        mesh.v.forEach(function (p) {
            minX = Math.min(minX, p[0]);
            maxX = Math.max(maxX, p[0]);
            minY = Math.min(minY, p[1]);
        });
        return { minX: minX, maxX: maxX, lift: -minY };
    }


    /* ---------------------------------------------------------
       Palette
       --------------------------------------------------------- */

    const C = {
        amber: [255, 178, 28],
        dark: [34, 40, 64],
        joint: [28, 34, 54],
        graphite: [46, 52, 76],
        armor: [212, 220, 236],
        steel: [150, 162, 192],
        belt: [14, 20, 38],
        stripe: [30, 42, 74],
        rail: [56, 70, 110],
        leg: [36, 46, 78],
        gantry: [64, 80, 124],
        cam: [22, 28, 50],
        lens: [59, 224, 255],
        pad: [22, 30, 54],
        prop: [190, 204, 230],
        humanoid: [90, 169, 255],
        drone: [43, 255, 136],
        weapon: [255, 77, 109],
        red: [255, 60, 90],
        green: [43, 255, 136],
        stop: [255, 178, 28]
    };

    const LIGHT = normalize([0.45, 1.0, 0.55]);


    /* ---------------------------------------------------------
       Cell layout (world units ≈ cm)
       --------------------------------------------------------- */

    const BELT_TOP = 38;
    const BELT_Z = 24;
    const BELT_X0 = -430;
    const BELT_X1 = 30;
    const CAM_X = -150;
    const SPAWN_X = -470;
    const GAP = 10;
    const BELT_SPEED = 36;

    const BX = 98;          /* arm base */
    const BZ = 0;
    const SH = 52;          /* shoulder height */
    const L1 = 88;          /* upper arm */
    const L2 = 82;          /* forearm */
    const GRIP = 27;        /* wrist → grip point */

    const PAD_TOP = 4;

    /* Staging bays. face: the yaw each item settles to (humanoids face the viewer) */
    const BAYS = {
        humanoid: {
            label: "BAY A · HUMANOID", x: 178, z: 82, hx: 34, hz: 30, color: C.humanoid, face: -2.2,
            slots: [[-17, -14], [17, -14], [-17, 14], [17, 14]], items: []
        },
        drone: {
            label: "BAY B · UAV", x: 58, z: -104, hx: 34, hz: 30, color: C.drone, face: 0.4,
            slots: [[-16, -14], [16, -14], [-16, 14], [16, 14]], items: []
        },
        weapon: {
            label: "BAY C · ORDNANCE", x: 214, z: -26, hx: 32, hz: 30, color: C.weapon, face: 0,
            slots: [[0, -19], [0, -6.5], [0, 6.5], [0, 19]], items: []
        }
    };


    /* Static geometry ------------------------------------------------ */

    const statics = [];

    function addStatic(mesh, bias) {
        statics.push({ mesh: mesh, bias: bias || 0 });
    }

    /* Belt surface in short segments (keeps painter's sort honest) */
    for (let x = BELT_X0; x < BELT_X1; x += 26) {
        const x2 = Math.min(BELT_X1, x + 26);
        addStatic(quad([[x, BELT_TOP, -BELT_Z], [x, BELT_TOP, BELT_Z], [x2, BELT_TOP, BELT_Z], [x2, BELT_TOP, -BELT_Z]], C.belt), 6);
    }

    /* Side rails with a cyan guide light, plus legs */
    for (let x = BELT_X0; x < BELT_X1; x += 52) {
        const x2 = Math.min(BELT_X1, x + 52);
        addStatic(box(x, 30, BELT_Z, x2, BELT_TOP + 5, BELT_Z + 4, C.rail, ["bottom"]));
        addStatic(box(x, 30, -BELT_Z - 4, x2, BELT_TOP + 5, -BELT_Z, C.rail, ["bottom"]));
        addStatic(box(x + 2, 33, BELT_Z + 4, x2 - 2, 34.4, BELT_Z + 4.4, C.lens, ["back", "bottom", "top"], { e: true }), -1);
    }

    [-350, -230, -90, 10].forEach(function (x) {
        addStatic(box(x, 0, BELT_Z - 1, x + 7, 30, BELT_Z + 4, C.leg, ["top", "bottom"]));
        addStatic(box(x, 0, -BELT_Z - 4, x + 7, 30, -BELT_Z + 1, C.leg, ["top", "bottom"]));
    });

    /* End roller + hard stop */
    addStatic(bake(frustum(5, 5, -BELT_Z, BELT_Z, 10, C.steel), mul(T(BELT_X1, BELT_TOP - 5, 0), RX(Math.PI / 2))));
    addStatic(box(BELT_X1 - 2, BELT_TOP, -BELT_Z, BELT_X1 + 2, BELT_TOP + 9, BELT_Z, C.stop));

    /* Vision gantry */
    addStatic(box(CAM_X - 4, 0, 36, CAM_X + 4, 140, 42, C.gantry, ["bottom"]));
    addStatic(box(CAM_X - 4, 0, -42, CAM_X + 4, 140, -36, C.gantry, ["bottom"]));
    [[-46, -15], [-15, 15], [15, 46]].forEach(function (seg) {
        addStatic(box(CAM_X - 6, 132, seg[0], CAM_X + 6, 143, seg[1], C.gantry));
    });
    addStatic(box(CAM_X - 10, 116, -10, CAM_X + 10, 132, 10, C.cam));
    addStatic(bake(frustum(5.5, 5.5, 110, 116, 10, C.lens, { e: true }), T(CAM_X, 0, 0)));
    addStatic(box(CAM_X - 6, 128, 10, CAM_X - 2, 131, 10.6, C.red, ["back"], { e: true }), -1);

    /* Staging bays: pad, glowing rim, slot markers */
    Object.keys(BAYS).forEach(function (key) {
        const b = BAYS[key];
        const x0 = b.x - b.hx, x1 = b.x + b.hx, z0 = b.z - b.hz, z1 = b.z + b.hz;
        addStatic(box(x0, 0, z0, x1, PAD_TOP, z1, C.pad, ["bottom"]), 40);
        const glow = { e: true };
        addStatic(box(x0, PAD_TOP, z1 - 1.4, x1, PAD_TOP + 0.6, z1, b.color, ["bottom"], glow), 30);
        addStatic(box(x0, PAD_TOP, z0, x1, PAD_TOP + 0.6, z0 + 1.4, b.color, ["bottom"], glow), 30);
        addStatic(box(x0, PAD_TOP, z0, x0 + 1.4, PAD_TOP + 0.6, z1, b.color, ["bottom"], glow), 30);
        addStatic(box(x1 - 1.4, PAD_TOP, z0, x1, PAD_TOP + 0.6, z1, b.color, ["bottom"], glow), 30);
        b.slots.forEach(function (s) {
            const sx = b.x + s[0], sz = b.z + s[1];
            addStatic(quad([[sx - 6, PAD_TOP + 0.1, sz - 6], [sx - 6, PAD_TOP + 0.1, sz + 6], [sx + 6, PAD_TOP + 0.1, sz + 6], [sx + 6, PAD_TOP + 0.1, sz - 6]], b.color, { alpha: 0.16, both: true }), 34);
        });
    });

    /* Arm base plate (does not rotate) */
    addStatic(bake(frustum(34, 30, 0, 9, 18, C.dark), T(BX, 0, BZ)));
    addStatic(bake(frustum(30.5, 30.5, 9, 9.6, 18, C.amber, { e: true, capBottom: false }), T(BX, 0, BZ)), -1);

    /* ---------------------------------------------------------
       OT network: the cell is a secured plant, laid out in
       Purdue-model zones. L1 control (PLCs), L2 supervisory
       (HMI, SCADA, network sensor), L3 operations + DMZ
       (historian / core switch, OT firewall).
       --------------------------------------------------------- */

    const GLASS = [14, 22, 40];
    const leds = [];                  /* blinking status lights, animated per frame */

    function addLed(mesh, rate, phase, mode) {
        leds.push({ mesh: mesh, rate: rate, phase: phase, mode: mode || "blink" });
    }

    /* PLC cabinets (front faces +z, toward the cell) */
    [[-112, "PLC-01"], [-78, "PLC-02"]].forEach(function (p, i) {
        const x0 = p[0];
        addStatic(box(x0 - 1, 0, -97, x0 + 31, 4, -79, C.dark, ["bottom"]));
        addStatic(box(x0, 4, -96, x0 + 30, 64, -80, C.graphite, ["bottom"]));
        addStatic(box(x0 + 4, 24, -80, x0 + 26, 56, -79.4, GLASS, ["back", "bottom"]), -0.5);
        addStatic(box(x0 + 6, 42, -79.4, x0 + 24, 50, -78.9, C.steel, ["back", "bottom"]), -0.8);
        addStatic(box(x0, 60, -80, x0 + 30, 62, -79.5, C.amber, ["back", "bottom"], { e: true }), -0.8);
        for (let k = 0; k < 4; k++) {
            const lx = x0 + 7 + k * 4.5;
            addLed(box(lx, 30, -79.4, lx + 2.2, 32.2, -78.8, k === 3 ? C.amber : C.green, ["back"], { e: true }), 1.4 + k * 0.7 + i, k * 1.3 + i);
        }
    });

    /* HMI-02: operator panel on a pedestal beside the line */
    addStatic(box(-210, 0, -70, -190, 2, -54, C.dark, ["bottom"]));
    addStatic(box(-202, 2, -64, -198, 40, -60, C.dark, ["bottom"]));
    addStatic(box(-216, 38, -66, -184, 60, -60, C.graphite));
    addStatic(box(-213, 41, -60, -187, 57, -59.6, [22, 70, 110], ["back"], { e: true }), -0.5);
    addStatic(box(-210, 51, -59.6, -196, 53.5, -59.2, C.lens, ["back"], { e: true }), -0.9);
    addStatic(box(-210, 46, -59.6, -201, 48.5, -59.2, C.green, ["back"], { e: true }), -0.9);
    addLed(box(-194, 44, -59.6, -190, 48, -59.2, C.amber, ["back"], { e: true }), 2.2, 0.5);

    /* SCADA workstation: desk, three screens, chair */
    addStatic(box(-216, 26, -230, -144, 30, -202, C.dark));
    addStatic(box(-214, 0, -228, -210, 26, -204, C.dark, ["top", "bottom"]));
    addStatic(box(-150, 0, -228, -146, 26, -204, C.dark, ["top", "bottom"]));
    [[-200, [40, 130, 210]], [-180, [30, 190, 120]], [-160, [210, 140, 40]]].forEach(function (m) {
        const cxm = m[0];
        addStatic(box(cxm - 1.5, 30, -225, cxm + 1.5, 37, -222, C.joint, ["bottom"]));
        addStatic(box(cxm - 10, 36, -226, cxm + 10, 51, -222, C.joint));
        addStatic(box(cxm - 9, 37, -222, cxm + 9, 50, -221.6, m[1].map((v) => Math.round(v * 0.55)), ["back"], { e: true }), -0.5);
        addLed(box(cxm - 7, 40, -221.6, cxm + 3, 42, -221.2, m[1], ["back"], { e: true }), 0.8, cxm, "fade");
    });
    addStatic(box(-186, 0, -196, -174, 16, -186, C.graphite));
    addStatic(box(-186, 16, -190, -174, 34, -187, C.graphite));

    /* Historian + core switch rack (L3) */
    addStatic(box(46, 0, -208, 70, 84, -184, C.graphite, ["bottom"]));
    for (let k = 0; k < 8; k++) {
        const y = 10 + k * 9;
        addStatic(box(49, y, -184, 63, y + 2, -183.6, [36, 60, 96], ["back"]), -0.5);
        addLed(box(65, y, -184, 67, y + 2, -183.5, k % 3 ? C.green : C.lens, ["back"], { e: true }), 3 + k * 0.9, k * 0.8);
    }
    addStatic(box(46, 80, -184, 70, 82, -183.6, C.lens, ["back"], { e: true }), -0.6);

    /* OT firewall at the DMZ edge */
    addStatic(box(122, 0, -175, 130, 30, -167, C.dark, ["bottom"]));
    addStatic(box(108, 30, -182, 144, 43, -160, C.graphite));
    const FW_STRIP = box(111, 34, -160, 141, 37.5, -159.6, C.red, ["back"], { e: true });
    for (let k = 0; k < 5; k++) {
        addLed(box(112 + k * 4, 39, -160, 114 + k * 4, 41, -159.6, C.green, ["back"], { e: true }), 5 + k, k);
    }

    /* Passive network detection sensor, fed by a SPAN port */
    addStatic(box(-143, 0, -133, -137, 22, -127, C.dark, ["bottom"]));
    addStatic(box(-154, 22, -140, -126, 31, -120, C.armor));
    const NDR_STRIP = box(-151, 25, -120, -129, 27.5, -119.6, C.green, ["back"], { e: true });
    const NDR_ALERT = box(-151, 25, -120, -129, 27.5, -119.6, C.amber, ["back"], { e: true });

    /* CCTV on poles */
    [[256, -156, -1], [-250, -262, 1]].forEach(function (p) {
        const x = p[0], z = p[1], s = p[2];
        addStatic(box(x - 2, 0, z - 2, x + 2, 96, z + 2, C.dark, ["bottom"]));
        addStatic(box(x + (s < 0 ? -12 : 0), 92, z - 1.2, x + (s < 0 ? 0 : 12), 95, z + 1.2, C.dark));
        const bx = x + s * 14;
        addStatic(box(bx - 7, 84, z - 4, bx + 7, 92, z + 4, C.armor));
        addLed(box(bx + s * 7, 86, z - 2, bx + s * 7.6, 90, z + 2, C.red, null, { e: true }), 1.1, x);
    });

    /* Zones (floor polygons, [x, z]) */
    const ZONES = [
        { label: "L1 · CONTROL", color: "255,178,28", poly: [[-440, -44], [-125, -44], [-125, -150], [272, -150], [272, 136], [-440, 136]], tag: [-436, 128] },
        { label: "L2 · SUPERVISORY", color: "59,224,255", poly: [[-262, -262], [-132, -262], [-132, -50], [-262, -50]], tag: [-258, -56] },
        { label: "L3 · OPS + DMZ", color: "255,77,109", poly: [[30, -240], [164, -240], [164, -156], [30, -156]], tag: [34, -162] }
    ];

    /* Device anchors for labels: [x, y, z] */
    const TAGS = [
        { name: "PLC-01", at: [-97, 70, -88], c: "255,178,28" },
        { name: "PLC-02", at: [-63, 70, -88], c: "255,178,28" },
        { name: "HMI-02", at: [-200, 66, -63], c: "59,224,255" },
        { name: "SCADA", at: [-180, 58, -224], c: "59,224,255" },
        { name: "NDR SENSOR", at: [-140, 36, -130], c: "43,255,136" },
        { name: "HISTORIAN · CORE SW", at: [58, 90, -196], c: "255,77,109" },
        { name: "FW-OT", at: [126, 48, -171], c: "255,77,109" }
    ];

    /* Cable runs on the floor, [x, z] polylines */
    const LINKS = {
        scada: [[-180, -202], [-180, -176], [44, -176], [44, -184]],
        fw: [[70, -190], [100, -190], [100, -171], [108, -171]],
        hmi: [[40, -184], [40, -168], [-200, -168], [-200, -70]],
        plc1: [[50, -184], [50, -160], [-97, -160], [-97, -97]],
        plc2: [[56, -184], [56, -152], [-63, -152], [-63, -97]],
        cam: [[-97, -79], [-97, -54], [-150, -54], [-150, -42]],
        arm: [[-63, -79], [-63, -52], [64, -52], [76, -24]],
        span: [[62, -184], [62, -144], [-140, -144], [-140, -140]]
    };
    const ANOMALY_PATH = [[-200, -70], [-200, -168], [-97, -168], [-97, -97]];
    const INTERNET = [330, -440];
    const FW_POS = [126, 44, -171];
    const NDR_POS = [-140, 32, -130];
    const PLC1_POS = [-97, 66, -88];

    function pathInfo(pts) {
        const cum = [0];
        for (let i = 1; i < pts.length; i++) {
            cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
        }
        return { pts: pts, cum: cum, len: cum[cum.length - 1] };
    }

    function pathPoint(info, s) {
        const pts = info.pts;
        for (let i = 1; i < pts.length; i++) {
            if (s <= info.cum[i] || i === pts.length - 1) {
                const seg = info.cum[i] - info.cum[i - 1] || 1;
                const t = clamp((s - info.cum[i - 1]) / seg, 0, 1);
                return [lerp(pts[i - 1][0], pts[i][0], t), lerp(pts[i - 1][1], pts[i][1], t)];
            }
        }
        return pts[pts.length - 1];
    }

    const LINK_INFO = Object.keys(LINKS).map((k) => Object.assign({ key: k }, pathInfo(LINKS[k])));


    /* Scan beam: translucent pyramid from the lens to the belt */
    const beamTip = [CAM_X, 110, 0];
    const beamBase = [[CAM_X - 12, BELT_TOP + 0.4, -BELT_Z], [CAM_X + 12, BELT_TOP + 0.4, -BELT_Z], [CAM_X + 12, BELT_TOP + 0.4, BELT_Z], [CAM_X - 12, BELT_TOP + 0.4, BELT_Z]];
    const beamFaces = [];
    for (let k = 0; k < 4; k++) {
        const a = beamBase[k];
        const b = beamBase[(k + 1) % 4];
        beamFaces.push(makeMesh([beamTip, a, b], [{ i: [0, 1, 2], c: C.lens, alpha: 0.06, both: true }]));
    }


    /* Arm parts (local meshes; transforms set every frame) ------------ */

    const ARM = {
        turret: frustum(22, 21, 9, 30, 14, C.amber),
        yoke: box(-13, 28, -21, 13, 50, 21, C.amber),
        beacon: box(-4, 50, -4, 4, 54, 4, C.amber, ["bottom"], { e: true }),
        shoulder: bake(frustum(14, 14, -24, 24, 14, C.dark), RX(Math.PI / 2)),
        upper: box(-6, -9.5, -9, L1 + 6, 9.5, 9, C.amber),
        upperLight: box(8, 9.5, -1.2, L1 - 8, 10.2, 1.2, C.lens, ["bottom"], { e: true }),
        elbow: bake(frustum(11.5, 11.5, -17, 17, 14, C.dark), RX(Math.PI / 2)),
        fore: box(-4, -7.5, -7, L2 + 4, 7.5, 7, C.amber),
        wrist: bake(frustum(8.5, 8.5, -11, 11, 12, C.dark), RX(Math.PI / 2)),
        wristLink: box(-5.5, -15, -5.5, 5.5, 0, 5.5, C.dark),
        palm: box(-7.5, -20, -13, 7.5, -15, 13, C.steel),
        finger: box(-3.2, -35, -2.6, 3.2, -20, 2.6, C.steel)
    };


    /* Items ----------------------------------------------------------
       Each mesh's origin is its grip point (where the fingers close). */

    /* Humanoid robot, facing +x, gripped by the head */
    const HUMANOID = (function () {
        const parts = [
            box(-3.8, -4.2, -3.6, 3.8, 4.4, 3.6, C.armor),
            box(3.8, -0.8, -3.0, 4.4, 1.8, 3.0, C.humanoid, null, { e: true }),
            box(-1, 4.4, -0.6, 1, 5.6, 0.6, C.dark),
            box(-1.5, -1, -4.3, 1.5, 2, -3.6, C.dark),
            box(-1.5, -1, 3.6, 1.5, 2, 4.3, C.dark),
            box(-1.6, -7, -1.6, 1.6, -4.2, 1.6, C.joint),
            box(-4.2, -16, -7.5, 4.6, -7, 7.5, C.armor),
            box(4.6, -12.5, -1.6, 5.1, -9.5, 1.6, C.lens, null, { e: true }),
            box(-3, -20, -5, 3, -16, 5, C.joint),
            box(-3.8, -23.5, -6.2, 3.8, -20, 6.2, C.armor)
        ];
        [-1, 1].forEach(function (s) {
            const lz = 3.4 * s;
            parts.push(
                box(-2.6, -32, lz - 2.4, 2.6, -23.5, lz + 2.4, C.armor),
                box(-2.2, -34, lz - 2, 2.6, -32, lz + 2, C.joint),
                box(-2.4, -41.5, lz - 2.2, 2.4, -34, lz + 2.2, C.armor),
                box(-3, -44, lz - 2.3, 5, -41.5, lz + 2.3, C.dark)
            );
            const az = 9.6 * s;
            parts.push(
                box(-2.8, -10, az - 2.2, 2.8, -6.5, az + 2.2, C.armor),
                box(-2, -18, az - 1.7, 2, -10, az + 1.7, C.joint),
                box(-2.2, -26, az - 1.9, 2.2, -18, az + 1.9, C.armor),
                box(-1.6, -29, az - 1.4, 1.6, -26, az + 1.4, C.dark)
            );
        });
        return merge(parts);
    })();

    /* Quad-rotor drone; rotors are drawn separately so they can spin */
    const DRONE_ARM = 11.5;
    const ROTORS = [];
    const DRONE = (function () {
        const parts = [
            box(-6, -2.5, -4.5, 6, 2.5, 4.5, C.graphite),
            box(-4, 2.5, -3, 3, 4.2, 3, C.armor),
            box(6, -1, -1.5, 7.2, 1, 1.5, C.lens, null, { e: true }),
            box(3, -5, -1.6, 6, -2.5, 1.6, C.dark),
            box(6, -4.4, -1, 6.5, -3.2, 1, C.lens, null, { e: true })
        ];
        for (let k = 0; k < 4; k++) {
            const a = Math.PI / 4 + (k * Math.PI) / 2;
            const px = DRONE_ARM * Math.cos(a);
            const pz = -DRONE_ARM * Math.sin(a);
            parts.push(bake(box(2, -0.8, -0.9, DRONE_ARM + 0.5, 0.8, 0.9, C.dark), RY(a)));
            parts.push(bake(frustum(1.9, 1.9, 0.8, 3.4, 8, C.steel), T(px, 0, pz)));
            parts.push(bake(frustum(5.4, 5.4, 3.7, 3.8, 14, C.lens, { alpha: 0.13, both: true, capBottom: false }), T(px, 0, pz)));
            parts.push(bake(box(-0.8, -1.6, -0.8, 0.8, -0.8, 0.8, px > 0 ? C.green : C.red, ["top"], { e: true }), T(px, 0, pz)));
            ROTORS.push([px, 3.5, pz]);
        }
        [-1, 1].forEach(function (s) {
            const sz = 4 * s;
            parts.push(box(-6.5, -6.8, sz - 0.6, 6.5, -6, sz + 0.6, C.dark));
            parts.push(box(-3.5, -6, sz - 0.5, -2.5, -2.5, sz + 0.5, C.dark));
            parts.push(box(2.5, -6, sz - 0.5, 3.5, -2.5, sz + 0.5, C.dark));
        });
        return merge(parts);
    })();
    const PROP = box(-4.9, 0, -0.7, 4.9, 0.35, 0.7, C.prop);

    /* Assault rifle model, lying along x */
    const RIFLE = merge([
        box(-8, -2.5, -2.2, 8, 2.5, 2.2, C.graphite),
        box(8, -2, -1.9, 18, 1.8, 1.9, C.dark),
        bake(frustum(1.1, 1.1, 18, 27, 8, C.steel), mul(T(0, 0.4, 0), RZ(-Math.PI / 2))),
        bake(frustum(1.7, 1.7, 27, 30, 8, C.dark), mul(T(0, 0.4, 0), RZ(-Math.PI / 2))),
        box(-6, 2.5, -1, 16, 3.2, 1, C.steel),
        bake(frustum(1.8, 1.8, -4, 7, 10, C.dark), mul(T(0, 5.8, 0), RZ(-Math.PI / 2))),
        bake(frustum(1.5, 1.5, 7, 7.4, 10, C.red, { e: true }), mul(T(0, 5.8, 0), RZ(-Math.PI / 2))),
        box(-2, 3.2, -0.7, -0.6, 4.2, 0.7, C.dark),
        box(3.6, 3.2, -0.7, 5, 4.2, 0.7, C.dark),
        box(1, -9, -1.5, 5, -2.5, 1.5, C.dark),
        box(-6, -8, -1.4, -3, -2.5, 1.4, C.dark),
        box(-20, -4, -1.8, -8, 1.5, 1.8, C.graphite),
        box(-22, -6, -2, -20, 2, 2, C.dark),
        box(-6, 0, 2.2, 6, 0.8, 2.4, C.red, null, { e: true })
    ]);

    /* Missile, lying along x */
    const MISSILE = (function () {
        const parts = [
            bake(frustum(4, 4, -18, 14, 12, C.armor), RZ(-Math.PI / 2)),
            bake(frustum(4, 0.3, 14, 25, 12, C.armor, { capBottom: false }), RZ(-Math.PI / 2)),
            bake(frustum(3, 3.6, -21.5, -18, 12, C.dark), RZ(-Math.PI / 2)),
            bake(frustum(4.08, 4.08, 6, 8.5, 12, C.red, { e: true, capBottom: false, capTop: false }), RZ(-Math.PI / 2)),
            bake(frustum(4.08, 4.08, -6, -4.6, 12, C.dark, { capBottom: false, capTop: false }), RZ(-Math.PI / 2))
        ];
        for (let k = 0; k < 4; k++) {
            const r = RX(Math.PI / 4 + (k * Math.PI) / 2);
            parts.push(bake(box(-18, 3.6, -0.35, -11, 8.6, 0.35, C.graphite), r));
            parts.push(bake(box(4, 3.6, -0.3, 8, 6, 0.3, C.graphite), r));
        }
        return merge(parts);
    })();

    function kind(mesh, g, bay, label) {
        return Object.assign({ mesh: mesh, g: g, bay: bay, label: label }, extents(mesh));
    }

    const KINDS = {
        humanoid: kind(HUMANOID, 4.0, "humanoid", "HUMANOID"),
        drone: kind(DRONE, 5.0, "drone", "UAV-QUAD"),
        rifle: kind(RIFLE, 2.8, "weapon", "RIFLE"),
        missile: kind(MISSILE, 4.5, "weapon", "MISSILE")
    };


    /* ---------------------------------------------------------
       Simulation state
       --------------------------------------------------------- */

    const state = {
        time: 0,
        belt: [],
        loose: [],
        counts: { humanoid: 0, drone: 0, weapon: 0 },
        spawnIn: 1.4,
        stripe: 0,
        detections: [],
        beamFlash: 0
    };

    /* OT network simulation ------------------------------------------ */

    const net = {
        packets: [],
        fx: [],
        spawnIn: 0.2,
        threatIn: 3.5,
        anomalyIn: 9,
        blocked: 0,
        alerts: 0,
        fwFlash: 0,
        ndrFlash: 0,
        ndrAmber: false
    };

    function sendPacket(info, opts) {
        const o = opts || {};
        net.packets.push({
            info: info,
            s: o.reverse ? info.len : 0,
            dir: o.reverse ? -1 : 1,
            speed: o.speed || 95,
            color: o.color || "59,224,255",
            kind: o.kind || "data",
            y: o.y || 1,
            onArrive: o.onArrive
        });
    }

    function addFx(type, pos, text, color) {
        net.fx.push({ type: type, pos: pos, text: text, color: color, t0: state.time });
    }

    function launchThreat() {
        const info = pathInfo([INTERNET, [FW_POS[0], FW_POS[2]]]);
        sendPacket(info, {
            kind: "threat", color: "255,77,109", speed: 150, y: 40,
            onArrive: function () {
                net.blocked += 1;
                net.fwFlash = 1;
                addFx("ring", FW_POS, "BLOCKED · FW-OT", "255,77,109");
                if (hud.blocked) { hud.blocked.textContent = String(net.blocked); }
            }
        });
    }

    function launchAnomaly() {
        net.ndrFlash = 1;
        net.ndrAmber = true;
        addFx("ring", NDR_POS, "ANOMALY · HMI-02 → PLC-01 WRITE", "255,178,28");
        sendPacket(pathInfo(ANOMALY_PATH), {
            kind: "anomaly", color: "255,178,28", speed: 70, y: 1.5,
            onArrive: function () {
                net.alerts += 1;
                net.ndrAmber = false;
                addFx("ring", PLC1_POS, "CONTAINED · WRITE DENIED", "43,255,136");
                if (hud.alerts) { hud.alerts.textContent = String(net.alerts); }
            }
        });
    }

    function stepNet(dt) {
        net.fwFlash = Math.max(0, net.fwFlash - dt * 1.4);
        net.ndrFlash = Math.max(0, net.ndrFlash - dt * 0.8);

        net.spawnIn -= dt;
        if (net.spawnIn <= 0) {
            const info = LINK_INFO[Math.floor(Math.random() * LINK_INFO.length)];
            const span = info.key === "span";
            sendPacket(info, {
                reverse: Math.random() < 0.5 && !span,
                color: span ? "43,255,136" : (Math.random() < 0.7 ? "59,224,255" : "43,255,136"),
                speed: rand(80, 120)
            });
            net.spawnIn = rand(0.12, 0.3);
        }

        net.threatIn -= dt;
        if (net.threatIn <= 0) {
            launchThreat();
            net.threatIn = rand(4.5, 7.5);
        }

        net.anomalyIn -= dt;
        if (net.anomalyIn <= 0) {
            launchAnomaly();
            net.anomalyIn = rand(11, 16);
        }

        for (let i = net.packets.length - 1; i >= 0; i--) {
            const p = net.packets[i];
            p.s += p.speed * p.dir * dt;
            if (p.s > p.info.len || p.s < 0) {
                net.packets.splice(i, 1);
                if (p.onArrive) { p.onArrive(); }
            }
        }

        net.fx = net.fx.filter((f) => state.time - f.t0 < 2.2);
    }

    const HOME = (function () {
        const a = (150 * Math.PI) / 180;
        return [BX + 74 * Math.cos(a), 124, BZ - 74 * Math.sin(a)];
    })();

    const arm = {
        tip: HOME.slice(),
        yaw: Math.PI * 0.8,
        a1: 1.2,
        a2: -1.6,
        wrist: 0,
        open: 1,
        openTarget: 1,
        segs: [],
        seg: null,
        carrying: null,
        atHome: true,
        cycleStart: 0
    };

    function randomKind() {
        const r = Math.random();
        if (r < 0.34) { return "humanoid"; }
        if (r < 0.67) { return "drone"; }
        return Math.random() < 0.5 ? "rifle" : "missile";
    }

    function newItem(name, x) {
        const k = KINDS[name];
        return {
            kind: name,
            spec: k,
            bay: k.bay,
            mesh: k.mesh,
            x: x,
            y: BELT_TOP + k.lift,
            z: rand(-2, 2),
            yaw: rand(-0.1, 0.1),
            classified: false,
            conf: 0,
            mode: "belt",
            vy: 0,
            restY: 0,
            scale: 1,
            removeAt: 0,
            slot: -1,
            relYaw: 0,
            relStart: 0,
            relTarget: 0,
            spin: rand(0, 6)
        };
    }

    /* Furthest x an item may reach on the belt: hard stop or the item ahead */
    function beltLimit(item, ahead) {
        if (!ahead) {
            return BELT_X1 - 3 - item.spec.maxX;
        }
        return ahead.x + ahead.spec.minX - GAP - item.spec.maxX;
    }

    function spawn(force) {
        const last = state.belt[state.belt.length - 1];
        if (state.belt.length >= (force ? 8 : 5)) {
            return false;
        }
        const item = newItem(randomKind(), SPAWN_X);
        if (last) {
            const limit = beltLimit(item, last);
            if (limit < SPAWN_X) {
                if (!force) {
                    return false;
                }
                item.x = limit;
            }
        }
        state.belt.push(item);
        return true;
    }

    function classify(item) {
        item.classified = true;
        item.conf = rand(0.91, 0.995);
        state.detections.push({ item: item, t0: state.time });
        state.beamFlash = 1;
        if (hud.vision) {
            hud.vision.textContent = item.spec.label.toLowerCase() + " " + item.conf.toFixed(2);
        }
    }

    function slotPos(bay, slot) {
        const s = bay.slots[slot];
        return [bay.x + s[0], bay.z + s[1]];
    }

    /* Free slot in a bay; when full the oldest unit is cleared out */
    function pickSlot(bayKey) {
        const bay = BAYS[bayKey];
        const used = bay.items.filter((i) => !i.removeAt).map((i) => i.slot)
            .concat(state.loose.filter((i) => i.bay === bayKey).map((i) => i.slot));
        for (let k = 0; k < bay.slots.length; k++) {
            if (used.indexOf(k) === -1) {
                return k;
            }
        }
        const oldest = bay.items.find((i) => !i.removeAt);
        oldest.removeAt = state.time;
        return oldest.slot;
    }

    function landInBay(item) {
        item.mode = "bay";
        BAYS[item.bay].items.push(item);
        state.counts[item.bay] += 1;
        if (hud[item.bay]) {
            hud[item.bay].textContent = String(state.counts[item.bay]);
        }
    }


    /* ---------------------------------------------------------
       Arm: inverse kinematics + motion segments
       --------------------------------------------------------- */

    function toPolar(p) {
        return { a: Math.atan2(-(p[2] - BZ), p[0] - BX), r: Math.hypot(p[0] - BX, p[2] - BZ), y: p[1] };
    }

    function fromPolar(a, r, y) {
        return [BX + r * Math.cos(a), y, BZ - r * Math.sin(a)];
    }

    function solveArm(tip) {
        const dx = tip[0] - BX;
        const dz = tip[2] - BZ;
        const yaw = Math.atan2(-dz, dx);
        arm.yaw = arm.yaw + wrap(yaw - arm.yaw);

        let r = Math.max(6, Math.hypot(dx, dz));
        let h = tip[1] + GRIP - SH;
        let d = Math.hypot(r, h);
        const maxD = L1 + L2 - 0.5;
        const minD = Math.abs(L1 - L2) + 4;
        if (d > maxD || d < minD) {
            const s = clamp(d, minD, maxD) / d;
            r *= s;
            h *= s;
            d = clamp(d, minD, maxD);
        }
        const c2 = clamp((d * d - L1 * L1 - L2 * L2) / (2 * L1 * L2), -1, 1);
        const a2 = -Math.acos(c2);
        arm.a2 = a2;
        arm.a1 = Math.atan2(h, r) - Math.atan2(L2 * Math.sin(a2), L1 + L2 * Math.cos(a2));
    }

    function gripFor(item) {
        /* finger inner face (offset − 2.6) closes on the item's half-width */
        return clamp((item.spec.g + 2.6 - 4) / 9, 0, 1);
    }

    function startCycle(item) {
        arm.atHome = false;
        arm.cycleStart = state.time;
        const top = BELT_TOP + item.spec.lift;
        const above = [item.x, top + 40, item.z];
        const at = [item.x, top, item.z];

        const bay = BAYS[item.bay];
        item.slot = pickSlot(item.bay);
        const sp = slotPos(bay, item.slot);
        const rest = PAD_TOP + item.spec.lift;
        const bayAbove = [sp[0], rest + 46, sp[1]];
        const bayAt = [sp[0], rest + 3, sp[1]];

        /* Wrist turns the unit so it lands squared up in its bay */
        const finalYaw = Math.atan2(-(sp[1] - BZ), sp[0] - BX);
        item.relTarget = bay.face - finalYaw;

        arm.segs = [
            { mode: "polar", to: above, dur: 0.85, open: 1, arc: 12 },
            { mode: "lin", to: at, dur: 0.42 },
            { wait: 0.24, open: gripFor(item), end: () => attach(item) },
            { mode: "lin", to: above, dur: 0.38 },
            { mode: "polar", to: bayAbove, dur: 1.1, arc: 18 },
            { mode: "lin", to: bayAt, dur: 0.36 },
            { wait: 0.16, open: 1, end: () => release(item) },
            { mode: "lin", to: bayAbove, dur: 0.3, end: cycleDone }
        ];
    }

    function goHome() {
        arm.segs = [{ mode: "polar", to: HOME, dur: 1.0, open: 1, arc: 6, end: () => { arm.atHome = true; } }];
    }

    function attach(item) {
        const index = state.belt.indexOf(item);
        if (index !== -1) {
            state.belt.splice(index, 1);
        }
        item.mode = "carried";
        item.relYaw = wrap(item.yaw - arm.yaw);
        item.relStart = item.relYaw;
        item.relTarget = item.relYaw + wrap(item.relTarget - item.relYaw);
        arm.carrying = item;
    }

    function release(item) {
        arm.carrying = null;
        item.mode = "falling";
        item.vy = 0;
        item.restY = PAD_TOP + item.spec.lift;
        state.loose.push(item);
    }

    function cycleDone() {
        const seconds = state.time - arm.cycleStart;
        if (hud.cycle) {
            hud.cycle.textContent = seconds.toFixed(1) + " s";
        }
    }

    function updateArm(dt) {

        if (!arm.seg && !arm.segs.length) {
            const first = state.belt[0];
            if (first && first.classified && first.x >= beltLimit(first, null) - 0.5) {
                startCycle(first);
            } else if (!arm.atHome) {
                goHome();
            }
        }

        if (!arm.seg && arm.segs.length) {
            arm.seg = arm.segs.shift();
            arm.seg.t = 0;
            arm.seg.from = arm.tip.slice();
            if (arm.seg.open !== undefined) {
                arm.openTarget = arm.seg.open;
            }
        }

        const seg = arm.seg;

        if (seg) {
            seg.t += dt;
            const dur = seg.wait !== undefined ? seg.wait : seg.dur;
            const t = clamp(seg.t / dur, 0, 1);

            if (seg.wait === undefined) {
                const e = ease(t);
                if (seg.mode === "polar") {
                    const f = toPolar(seg.from);
                    const g = toPolar(seg.to);
                    const a = f.a + wrap(g.a - f.a) * e;
                    arm.tip = fromPolar(a, lerp(f.r, g.r, e), lerp(f.y, g.y, e) + (seg.arc || 0) * Math.sin(Math.PI * e));
                } else {
                    arm.tip = [
                        lerp(seg.from[0], seg.to[0], e),
                        lerp(seg.from[1], seg.to[1], e) + (seg.arc || 0) * Math.sin(Math.PI * e),
                        lerp(seg.from[2], seg.to[2], e)
                    ];
                }
            }

            if (t >= 1) {
                arm.seg = null;
                if (seg.end) {
                    seg.end();
                }
            }
        }

        arm.open += (arm.openTarget - arm.open) * Math.min(1, dt * 14);

        /* Wrist rotation follows the carried unit, then relaxes */
        if (arm.carrying) {
            const it = arm.carrying;
            it.relYaw += (it.relTarget - it.relYaw) * Math.min(1, dt * 2.6);
            arm.wrist = it.relYaw - it.relStart;
        } else {
            arm.wrist += (0 - arm.wrist) * Math.min(1, dt * 4);
        }

        solveArm(arm.tip);
    }


    /* ---------------------------------------------------------
       Simulation step
       --------------------------------------------------------- */

    function step(dt) {

        state.time += dt;
        state.stripe = (state.stripe + BELT_SPEED * dt) % 18;
        state.beamFlash = Math.max(0, state.beamFlash - dt * 1.8);

        /* Spawning */
        state.spawnIn -= dt;
        if (state.spawnIn <= 0) {
            spawn(false);
            state.spawnIn = rand(2.6, 3.8);
        }

        /* Accumulating conveyor */
        for (let i = 0; i < state.belt.length; i++) {
            const item = state.belt[i];
            const limit = beltLimit(item, i === 0 ? null : state.belt[i - 1]);
            item.x = Math.min(item.x + BELT_SPEED * dt, limit);
            if (!item.classified && item.x >= CAM_X) {
                classify(item);
            }
        }

        updateArm(dt);

        /* Carried item follows the grip point */
        if (arm.carrying) {
            const it = arm.carrying;
            it.x = arm.tip[0];
            it.y = arm.tip[1];
            it.z = arm.tip[2];
            it.yaw = arm.yaw + it.relYaw;
        }

        /* Falling items */
        for (let i = state.loose.length - 1; i >= 0; i--) {
            const it = state.loose[i];
            it.vy -= 720 * dt;
            it.y += it.vy * dt;
            if (it.y <= it.restY) {
                it.y = it.restY;
                state.loose.splice(i, 1);
                landInBay(it);
            }
        }

        /* Cleared units: drones lift off, everything else de-materialises */
        Object.keys(BAYS).forEach(function (key) {
            const list = BAYS[key].items;
            for (let i = list.length - 1; i >= 0; i--) {
                const it = list[i];
                if (it.removeAt) {
                    const age = state.time - it.removeAt;
                    if (it.kind === "drone") {
                        it.y += dt * (40 + age * 120);
                        it.scale = Math.max(0, 1 - age / 1.1);
                    } else {
                        it.scale = Math.max(0, 1 - age / 0.45);
                    }
                    if (it.scale <= 0) {
                        list.splice(i, 1);
                    }
                }
            }
        });

        state.detections = state.detections.filter((d) => state.time - d.t0 < 1.3);

        stepNet(dt);
    }


    /* ---------------------------------------------------------
       Camera + projection
       --------------------------------------------------------- */

    let W = 0;
    let H = 0;
    let dpr = 1;
    let eye = [0, 0, 0];
    let fwd = [0, 0, -1];
    let right = [1, 0, 0];
    let up = [0, 1, 0];
    let focal = 1;
    let cx = 0;
    let cy = 0;

    const pointer = { x: 0, y: 0, tx: 0, ty: 0 };
    let scrollFactor = 0;

    function framing() {
        const aspect = W / Math.max(1, H);
        if (aspect >= 1.3) {
            /* Desktop: cell sits right of centre, under the name */
            return { fov: 29, dist: 720, yaw: -0.62, pitch: 0.36, target: [40, 58, 0], sx: 0.57, sy: 0.47 };
        }
        if (aspect >= 0.85) {
            return { fov: 31, dist: 800, yaw: -0.6, pitch: 0.33, target: [44, 62, 0], sx: 0.56, sy: 0.5 };
        }
        if (aspect >= 0.6) {
            /* Tablet portrait */
            return { fov: 34, dist: 1180, yaw: -0.52, pitch: 0.4, target: [72, 52, 0], sx: 0.5, sy: 0.52 };
        }
        /* Phone portrait: whole cell in the band between name and copy */
        return { fov: 36, dist: 1420, yaw: -0.54, pitch: 0.42, target: [84, 56, 0], sx: 0.5, sy: 0.46 };
    }

    function setCamera() {
        const f = framing();
        const yaw = f.yaw + pointer.x * 0.16 + Math.sin(state.time * 0.13) * 0.035;
        const pitch = f.pitch - pointer.y * 0.05 + scrollFactor * 0.22;
        const dist = f.dist + scrollFactor * 90;
        const t = f.target;
        eye = [
            t[0] + dist * Math.sin(yaw) * Math.cos(pitch),
            t[1] + dist * Math.sin(pitch),
            t[2] + dist * Math.cos(yaw) * Math.cos(pitch)
        ];
        fwd = normalize(sub(t, eye));
        right = normalize(cross(fwd, [0, 1, 0]));
        up = cross(right, fwd);
        focal = (H / 2) / Math.tan((f.fov * Math.PI) / 360);
        cx = W * f.sx;
        cy = H * f.sy;
    }

    function project(p) {
        const d = sub(p, eye);
        const z = dot(d, fwd);
        return [cx + (focal * dot(d, right)) / z, cy - (focal * dot(d, up)) / z, z];
    }


    /* ---------------------------------------------------------
       Drawing
       --------------------------------------------------------- */

    /* Multiply-style shading with a cool bounce from the night sky */
    const SKY = [30, 56, 130];
    const RIM = [60, 140, 220];

    const rgba = (c, a) => "rgba(" + c[0] + "," + c[1] + "," + c[2] + "," + (a === undefined ? 1 : a) + ")";

    function shadeColor(base, n, centre, alpha) {
        const diffuse = Math.max(0, dot(n, LIGHT));
        const toEye = normalize(sub(eye, centre));
        const rim = Math.pow(1 - Math.max(0, dot(n, toEye)), 3) * 0.26;
        const k = 0.3 + 0.72 * diffuse;
        const bounce = (1 - diffuse) * 0.24;
        const r = Math.round(clamp(base[0] * k + SKY[0] * bounce + RIM[0] * rim, 0, 255));
        const g = Math.round(clamp(base[1] * k + SKY[1] * bounce + RIM[1] * rim, 0, 255));
        const b = Math.round(clamp(base[2] * k + SKY[2] * bounce + RIM[2] * rim, 0, 255));
        return alpha === undefined ? "rgb(" + r + "," + g + "," + b + ")" : "rgba(" + r + "," + g + "," + b + "," + alpha + ")";
    }

    function collect(mesh, m, bias, out, opts) {
        const world = m ? mesh.v.map((p) => apply(m, p)) : mesh.v;
        const proj = world.map(project);
        const o = opts || {};

        for (let fi = 0; fi < mesh.f.length; fi++) {
            const face = mesh.f[fi];
            const idx = face.i;
            let sx = 0;
            let sy = 0;
            let sz = 0;
            let behind = false;
            for (let k = 0; k < idx.length; k++) {
                const p = world[idx[k]];
                sx += p[0];
                sy += p[1];
                sz += p[2];
                if (proj[idx[k]][2] < 5) {
                    behind = true;
                }
            }
            if (behind) {
                continue;
            }
            const centre = [sx / idx.length, sy / idx.length, sz / idx.length];
            const n = m ? normalize(applyDir(m, face.n)) : face.n;
            if (!face.both && dot(n, sub(eye, centre)) <= 0) {
                continue;
            }
            const depth = dot(sub(centre, eye), fwd) + (bias || 0);
            const pts = new Array(idx.length);
            for (let k = 0; k < idx.length; k++) {
                pts[k] = proj[idx[k]];
            }
            let alpha = face.alpha;
            if (o.alpha !== undefined) {
                alpha = alpha === undefined ? o.alpha : alpha * o.alpha;
            }
            let color;
            if (face.e || face.both) {
                color = rgba(face.c, alpha === undefined ? 1 : alpha);
            } else {
                color = shadeColor(face.c, n, centre, alpha);
            }
            out.push({ d: depth, pts: pts, col: color, stroke: !face.both && alpha === undefined });
        }
        return proj;
    }

    function floorPolygon(x, z, rx, rz, segments) {
        const pts = [];
        for (let k = 0; k < segments; k++) {
            const a = (k / segments) * Math.PI * 2;
            pts.push(project([x + Math.cos(a) * rx, 0, z + Math.sin(a) * rz]));
        }
        return pts;
    }

    function pathFrom(pts) {
        ctx.beginPath();
        ctx.moveTo(pts[0][0], pts[0][1]);
        for (let k = 1; k < pts.length; k++) {
            ctx.lineTo(pts[k][0], pts[k][1]);
        }
        ctx.closePath();
    }

    function glowPool(x, z, radius, rgb, strength) {
        const c = project([x, 0, z]);
        const edge = project([x + radius, 0, z]);
        const rr = Math.max(8, Math.hypot(edge[0] - c[0], edge[1] - c[1]) * 1.15);
        const g = ctx.createRadialGradient(c[0], c[1], 0, c[0], c[1], rr);
        g.addColorStop(0, "rgba(" + rgb + "," + strength + ")");
        g.addColorStop(1, "rgba(" + rgb + ",0)");
        ctx.fillStyle = g;
        pathFrom(floorPolygon(x, z, radius, radius, 28));
        ctx.fill();
    }

    function blobShadow(x, z, radius, strength) {
        const c = project([x, 0, z]);
        const edge = project([x + radius, 0, z]);
        const rr = Math.max(4, Math.hypot(edge[0] - c[0], edge[1] - c[1]));
        const g = ctx.createRadialGradient(c[0], c[1], 0, c[0], c[1], rr);
        g.addColorStop(0, "rgba(2,4,12," + strength + ")");
        g.addColorStop(1, "rgba(2,4,12,0)");
        ctx.fillStyle = g;
        pathFrom(floorPolygon(x, z, radius, radius * 0.8, 20));
        ctx.fill();
    }

    function drawFloor() {

        /* Grid, faded out radially */
        ctx.save();
        ctx.beginPath();
        for (let x = -520; x <= 560; x += 40) {
            const a = project([x, 0, -380]);
            const b = project([x, 0, 380]);
            ctx.moveTo(a[0], a[1]);
            ctx.lineTo(b[0], b[1]);
        }
        for (let z = -380; z <= 380; z += 40) {
            const a = project([-520, 0, z]);
            const b = project([560, 0, z]);
            ctx.moveTo(a[0], a[1]);
            ctx.lineTo(b[0], b[1]);
        }
        ctx.strokeStyle = "rgba(80,200,255,0.2)";
        ctx.lineWidth = 1;
        ctx.stroke();

        ctx.globalCompositeOperation = "destination-in";
        const c = project([40, 0, 0]);
        const mask = ctx.createRadialGradient(c[0], c[1], 0, c[0], c[1], Math.max(W, H) * 0.62);
        mask.addColorStop(0, "rgba(0,0,0,1)");
        mask.addColorStop(0.55, "rgba(0,0,0,0.55)");
        mask.addColorStop(1, "rgba(0,0,0,0)");
        ctx.fillStyle = mask;
        ctx.fillRect(0, 0, W, H);
        ctx.restore();

        /* Light pools: warm under the arm, cool under the camera, bay colours */
        glowPool(BX + 10, BZ, 150, "255,178,28", 0.12);
        glowPool(CAM_X, 0, 90, "59,224,255", 0.1 + state.beamFlash * 0.1);
        Object.keys(BAYS).forEach(function (key) {
            const b = BAYS[key];
            glowPool(b.x, b.z, 62, b.color.join(","), 0.16);
        });

        /* Safety zone tape around the robot */
        ctx.save();
        pathFrom(floorPolygon(BX + 30, BZ, 182, 168, 72));
        ctx.setLineDash([10, 9]);
        ctx.lineDashOffset = -state.time * 6;
        ctx.strokeStyle = "rgba(255,178,28,0.45)";
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.restore();

        drawZones();
        drawCables();

        /* Contact shadows */
        blobShadow(BX, BZ, 46, 0.55);
        Object.keys(BAYS).forEach((k) => blobShadow(BAYS[k].x, BAYS[k].z, 48, 0.4));
        const tipFloor = arm.tip;
        blobShadow(tipFloor[0], tipFloor[2], 20, clamp(0.35 - tipFloor[1] / 600, 0.08, 0.3));
    }

    const MONO = "ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";
    const compact = () => W < 640;

    function floorPath(poly, y) {
        ctx.beginPath();
        poly.forEach(function (p, i) {
            const q = project([p[0], y || 0, p[1]]);
            if (i) { ctx.lineTo(q[0], q[1]); } else { ctx.moveTo(q[0], q[1]); }
        });
    }

    function drawZones() {
        ctx.save();
        ZONES.forEach(function (z) {
            floorPath(z.poly, 0.2);
            ctx.closePath();
            ctx.fillStyle = "rgba(" + z.color + ",0.035)";
            ctx.fill();
            ctx.setLineDash([6, 6]);
            ctx.lineDashOffset = -state.time * 4;
            ctx.strokeStyle = "rgba(" + z.color + ",0.5)";
            ctx.lineWidth = 1.2;
            ctx.stroke();
            if (!compact()) {
                const t = project([z.tag[0], 0, z.tag[1]]);
                ctx.setLineDash([]);
                ctx.font = "700 9.5px " + MONO;
                ctx.fillStyle = "rgba(" + z.color + ",0.85)";
                ctx.fillText(z.label, t[0] + 4, t[1] - 4);
            }
        });
        ctx.restore();
    }

    function drawCables() {
        ctx.save();
        ctx.lineJoin = "round";
        LINK_INFO.forEach(function (info) {
            floorPath(info.pts, 0.4);
            if (info.key === "span") {
                ctx.setLineDash([3, 4]);
                ctx.strokeStyle = "rgba(43,255,136,0.35)";
            } else {
                ctx.setLineDash([]);
                ctx.strokeStyle = "rgba(59,224,255,0.2)";
            }
            ctx.lineWidth = 1.6;
            ctx.stroke();
        });
        ctx.setLineDash([]);
        /* Normal traffic rides the cables (under the equipment) */
        net.packets.forEach(function (p) {
            if (p.kind !== "data") { return; }
            const q = pathPoint(p.info, p.s);
            glowDot(project([q[0], p.y, q[1]]), p.color, 2, 7);
        });
        ctx.restore();
    }

    function glowDot(q, color, core, halo) {
        const g = ctx.createRadialGradient(q[0], q[1], 0, q[0], q[1], halo);
        g.addColorStop(0, "rgba(" + color + ",0.8)");
        g.addColorStop(1, "rgba(" + color + ",0)");
        ctx.fillStyle = g;
        ctx.beginPath();
        ctx.arc(q[0], q[1], halo, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = "rgb(" + color + ")";
        ctx.beginPath();
        ctx.arc(q[0], q[1], core, 0, Math.PI * 2);
        ctx.fill();
    }

    /* Attacks, anomalies, alert rings and device tags (drawn on top) */
    function drawSecurityOverlay() {
        ctx.save();

        net.packets.forEach(function (p) {
            if (p.kind === "data") { return; }
            const q = pathPoint(p.info, p.s);
            if (p.kind === "threat") {
                /* dashed trace from the internet edge */
                const a = project([INTERNET[0], p.y, INTERNET[1]]);
                const b = project([q[0], p.y, q[1]]);
                ctx.setLineDash([4, 5]);
                ctx.strokeStyle = "rgba(255,77,109,0.45)";
                ctx.lineWidth = 1.2;
                ctx.beginPath();
                ctx.moveTo(a[0], a[1]);
                ctx.lineTo(b[0], b[1]);
                ctx.stroke();
                ctx.setLineDash([]);
                glowDot(b, p.color, 3, 12);
            } else {
                glowDot(project([q[0], p.y, q[1]]), p.color, 3, 11);
            }
        });

        ctx.font = "700 10px " + MONO;
        ctx.textBaseline = "middle";

        net.fx.forEach(function (f) {
            const age = state.time - f.t0;
            const q = project(f.pos);
            const a = clamp(1 - age / 2.2, 0, 1);
            ctx.globalAlpha = a;
            ctx.strokeStyle = "rgb(" + f.color + ")";
            ctx.lineWidth = 1.6;
            for (let k = 0; k < 2; k++) {
                const r = 6 + ((age * 46 + k * 18) % 44);
                ctx.beginPath();
                ctx.arc(q[0], q[1], r, 0, Math.PI * 2);
                ctx.stroke();
            }
            if (!compact()) {
                const tw = ctx.measureText(f.text).width + 10;
                const tx = q[0] - tw / 2;
                const ty = q[1] - 34;
                ctx.fillStyle = "rgb(" + f.color + ")";
                ctx.fillRect(tx, ty - 8, tw, 16);
                ctx.fillStyle = "rgb(5,9,20)";
                ctx.fillText(f.text, tx + 5, ty);
            }
        });
        ctx.globalAlpha = 1;

        if (!compact()) {
            ctx.font = "600 9px " + MONO;
            TAGS.forEach(function (t) {
                const q = project(t.at);
                ctx.fillStyle = "rgba(" + t.c + ",0.9)";
                ctx.fillRect(q[0] - 2, q[1] - 2, 4, 4);
                ctx.fillStyle = "rgba(220,232,250,0.78)";
                ctx.fillText(t.name, q[0] + 6, q[1]);
            });
            const inet = project([INTERNET[0], 40, INTERNET[1]]);
            ctx.fillStyle = "rgba(255,77,109,0.75)";
            ctx.fillText("INTERNET / IT", inet[0] - 30, inet[1] - 10);
        }

        ctx.restore();
    }

    function itemMatrix(it) {
        let m = mul(T(it.x, it.y, it.z), RY(it.yaw));
        if (it.scale !== 1) {
            m = mul(m, [it.scale, 0, 0, 0, 0, it.scale, 0, 0, 0, 0, it.scale, 0]);
        }
        return m;
    }

    function drawBracketBox(x0, y0, x1, y1, color, alpha) {
        const len = Math.min(14, (x1 - x0) * 0.35, (y1 - y0) * 0.35);
        ctx.save();
        ctx.globalAlpha = alpha;
        ctx.strokeStyle = color;
        ctx.lineWidth = 1.6;
        ctx.beginPath();
        ctx.moveTo(x0, y0 + len); ctx.lineTo(x0, y0); ctx.lineTo(x0 + len, y0);
        ctx.moveTo(x1 - len, y0); ctx.lineTo(x1, y0); ctx.lineTo(x1, y0 + len);
        ctx.moveTo(x1, y1 - len); ctx.lineTo(x1, y1); ctx.lineTo(x1 - len, y1);
        ctx.moveTo(x0 + len, y1); ctx.lineTo(x0, y1); ctx.lineTo(x0, y1 - len);
        ctx.stroke();
        ctx.globalAlpha = alpha * 0.14;
        ctx.fillStyle = color;
        ctx.fillRect(x0, y0, x1 - x0, y1 - y0);
        ctx.restore();
    }

    function drawDetections(itemProjections) {
        ctx.save();
        ctx.font = "600 11px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";
        ctx.textBaseline = "middle";
        state.detections.forEach(function (det) {
            const proj = itemProjections.get(det.item);
            if (!proj) {
                return;
            }
            const age = state.time - det.t0;
            const alpha = age < 0.12 ? age / 0.12 : clamp(1 - (age - 0.9) / 0.4, 0, 1);
            let x0 = Infinity;
            let y0 = Infinity;
            let x1 = -Infinity;
            let y1 = -Infinity;
            proj.forEach(function (p) {
                x0 = Math.min(x0, p[0]);
                y0 = Math.min(y0, p[1]);
                x1 = Math.max(x1, p[0]);
                y1 = Math.max(y1, p[1]);
            });
            const pad = 5;
            x0 -= pad; y0 -= pad; x1 += pad; y1 += pad;
            const col = BAYS[det.item.bay].color;
            const css = "rgb(" + col.join(",") + ")";
            drawBracketBox(x0, y0, x1, y1, css, alpha);
            const label = det.item.spec.label + " " + det.item.conf.toFixed(2);
            const tw = ctx.measureText(label).width + 10;
            ctx.globalAlpha = alpha;
            ctx.fillStyle = css;
            ctx.fillRect(x0, y0 - 17, tw, 15);
            ctx.fillStyle = "rgb(5,9,20)";
            ctx.fillText(label, x0 + 5, y0 - 9.5);
        });
        ctx.restore();
    }

    function drawBayLabels() {
        ctx.save();
        ctx.font = "700 10px ui-monospace, SFMono-Regular, Menlo, Consolas, monospace";
        ctx.textBaseline = "middle";
        Object.keys(BAYS).forEach(function (key) {
            const b = BAYS[key];
            const p = project([b.x - b.hx, 0, b.z + b.hz + 9]);
            const live = b.items.filter((i) => !i.removeAt).length;
            const name = W < 640 ? b.label.split(" · ")[0] : b.label;
            const text = name + "  " + live + "/" + b.slots.length;
            ctx.globalAlpha = 0.9;
            ctx.fillStyle = "rgba(" + b.color.join(",") + ",0.9)";
            ctx.fillRect(p[0] - 1, p[1] - 6, 2, 12);
            ctx.fillText(text, p[0] + 6, p[1]);
        });
        ctx.restore();
    }

    function render() {

        setCamera();
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, W, H);

        drawFloor();

        const faces = [];

        statics.forEach((s) => collect(s.mesh, null, s.bias, faces));

        /* Status lights, firewall + sensor strips */
        leds.forEach(function (l) {
            const v = l.mode === "fade"
                ? 0.45 + 0.55 * (0.5 + 0.5 * Math.sin(state.time * l.rate + l.phase))
                : (Math.sin(state.time * l.rate + l.phase) > -0.2 ? 1 : 0.2);
            collect(l.mesh, null, -1, faces, { alpha: v });
        });
        collect(FW_STRIP, null, -1, faces, { alpha: 0.45 + 0.55 * net.fwFlash });
        if (net.ndrAmber) {
            collect(NDR_ALERT, null, -1, faces, { alpha: 0.5 + 0.5 * Math.abs(Math.sin(state.time * 8)) });
        } else {
            collect(NDR_STRIP, null, -1, faces, { alpha: 0.85 });
        }

        /* Moving belt cleats */
        for (let x = BELT_X0 + state.stripe; x < BELT_X1 - 2; x += 18) {
            collect(quad([[x, BELT_TOP + 0.2, -BELT_Z], [x, BELT_TOP + 0.2, BELT_Z], [x + 3, BELT_TOP + 0.2, BELT_Z], [x + 3, BELT_TOP + 0.2, -BELT_Z]], C.stripe), null, 4, faces);
        }

        /* Scan line on the belt + beam */
        collect(quad([[CAM_X - 1.6, BELT_TOP + 0.3, -BELT_Z], [CAM_X - 1.6, BELT_TOP + 0.3, BELT_Z], [CAM_X + 1.6, BELT_TOP + 0.3, BELT_Z], [CAM_X + 1.6, BELT_TOP + 0.3, -BELT_Z]], C.lens, { alpha: 0.85, both: true }), null, 2, faces);
        beamFaces.forEach((mesh) => collect(mesh, null, -2, faces, { alpha: 1 + state.beamFlash * 2.2 }));

        /* Arm */
        const MT = mul(T(BX, 0, BZ), RY(arm.yaw));
        const MS = mul(MT, T(0, SH, 0));
        const MU = mul(MS, RZ(arm.a1));
        const ME = mul(MU, T(L1, 0, 0));
        const MF = mul(ME, RZ(arm.a2));
        const MWr = mul(MF, T(L2, 0, 0));
        const MW = mul(mul(MWr, RZ(-(arm.a1 + arm.a2))), RY(arm.wrist));
        const g = 4 + 9 * arm.open;

        collect(ARM.turret, MT, 0, faces);
        collect(ARM.yoke, MT, 0, faces);
        collect(ARM.beacon, MT, 0, faces, { alpha: 0.55 + 0.45 * Math.abs(Math.sin(state.time * 3)) });
        collect(ARM.shoulder, MS, 0, faces);
        collect(ARM.upper, MU, 0, faces);
        collect(ARM.upperLight, MU, -0.5, faces);
        collect(ARM.elbow, ME, 0, faces);
        collect(ARM.fore, MF, 0, faces);
        collect(ARM.wrist, MWr, 0, faces);
        collect(ARM.wristLink, MW, 0, faces);
        collect(ARM.palm, MW, 0, faces);
        collect(ARM.finger, mul(MW, T(0, 0, g)), 0, faces);
        collect(ARM.finger, mul(MW, T(0, 0, -g)), 0, faces);

        /* Items */
        const itemProjections = new Map();
        const inBays = Object.keys(BAYS).reduce((all, k) => all.concat(BAYS[k].items), []);
        const allItems = state.belt.concat(state.loose, inBays, arm.carrying ? [arm.carrying] : []);
        allItems.forEach(function (it) {
            const bias = it.mode === "bay" ? 4 : 0;
            const m = itemMatrix(it);
            const proj = collect(it.mesh, m, bias, faces);
            itemProjections.set(it, proj);
            if (it.kind === "drone") {
                const speed = it.mode === "belt" ? 5 : 24;
                ROTORS.forEach(function (r, k) {
                    const a = it.spin + state.time * speed * (k % 2 ? 1 : -1);
                    collect(PROP, mul(m, mul(T(r[0], r[1], r[2]), RY(a))), bias - 0.5, faces);
                });
            }
        });

        faces.sort((a, b) => b.d - a.d);

        ctx.lineJoin = "round";
        ctx.lineWidth = 0.9;
        for (let i = 0; i < faces.length; i++) {
            const f = faces[i];
            pathFrom(f.pts);
            ctx.fillStyle = f.col;
            ctx.fill();
            if (f.stroke) {
                ctx.strokeStyle = f.col;
                ctx.stroke();
            }
        }

        drawBayLabels();
        drawSecurityOverlay();
        drawDetections(itemProjections);
    }


    /* ---------------------------------------------------------
       Sizing, loop, interaction
       --------------------------------------------------------- */

    let maxDpr = Math.min(window.devicePixelRatio || 1, 2);

    function resize() {
        const rect = canvas.getBoundingClientRect();
        W = Math.max(1, rect.width);
        H = Math.max(1, rect.height);
        dpr = maxDpr;
        canvas.width = Math.round(W * dpr);
        canvas.height = Math.round(H * dpr);
        if (!running) {
            render();
        }
    }

    let running = false;
    let visible = true;
    let rafId = 0;
    let last = 0;
    let slowFrames = 0;

    function loop(now) {
        rafId = 0;
        if (!running) {
            return;
        }
        const dt = Math.min(0.05, (now - (last || now)) / 1000);
        last = now;

        pointer.x += (pointer.tx - pointer.x) * Math.min(1, dt * 3);
        pointer.y += (pointer.ty - pointer.y) * Math.min(1, dt * 3);

        const t0 = performance.now();
        step(dt);
        render();
        const cost = performance.now() - t0;

        /* Adaptive resolution on slower devices */
        if (cost > 14 && maxDpr > 1) {
            slowFrames += 1;
            if (slowFrames > 40) {
                maxDpr = Math.max(1, maxDpr - 0.5);
                slowFrames = 0;
                resize();
            }
        } else {
            slowFrames = Math.max(0, slowFrames - 1);
        }

        rafId = requestAnimationFrame(loop);
    }

    function start() {
        if (running || reduceMotion || !visible || document.hidden) {
            return;
        }
        running = true;
        last = 0;
        rafId = requestAnimationFrame(loop);
    }

    function stop() {
        running = false;
        if (rafId) {
            cancelAnimationFrame(rafId);
        }
        rafId = 0;
    }

    /* Warm start: units already travelling, bays partly stocked */
    function warmStart() {
        ["missile", "humanoid", "drone"].forEach(function (name, i) {
            const item = newItem(name, [-40, -150, -260][i]);
            state.belt.push(item);
        });
        ["humanoid", "drone", "rifle", "humanoid", "missile", "drone", "humanoid"].forEach(function (name) {
            const it = newItem(name, 0);
            const bay = BAYS[it.bay];
            it.slot = pickSlot(it.bay);
            const sp = slotPos(bay, it.slot);
            it.x = sp[0];
            it.z = sp[1];
            it.y = PAD_TOP + it.spec.lift;
            it.yaw = bay.face + (it.bay === "weapon" ? (Math.random() < 0.5 ? 0 : Math.PI) : rand(-0.15, 0.15));
            landInBay(it);
        });
        for (let i = 0; i < 40; i++) {
            step(1 / 30);
        }
    }

    warmStart();

    if (reduceMotion) {
        for (let i = 0; i < 70; i++) {
            step(1 / 30);
        }
    }

    hero.addEventListener("pointermove", function (event) {
        if (event.pointerType !== "mouse") {
            return;
        }
        const rect = hero.getBoundingClientRect();
        pointer.tx = clamp(((event.clientX - rect.left) / rect.width - 0.5) * 2, -1, 1);
        pointer.ty = clamp(((event.clientY - rect.top) / rect.height - 0.5) * 2, -1, 1);
    });

    hero.addEventListener("pointerleave", function () {
        pointer.tx = 0;
        pointer.ty = 0;
    });

    canvas.addEventListener("click", function () {
        if (spawn(true)) {
            hero.classList.add("has-fed");
        }
    });

    window.addEventListener("scroll", function () {
        const rect = hero.getBoundingClientRect();
        scrollFactor = clamp(-rect.top / Math.max(1, rect.height), 0, 1);
    }, { passive: true });

    if ("ResizeObserver" in window) {
        new ResizeObserver(resize).observe(canvas);
    } else {
        window.addEventListener("resize", resize);
    }

    if ("IntersectionObserver" in window) {
        new IntersectionObserver(function (entries) {
            visible = entries[0].isIntersecting;
            if (visible) {
                start();
            } else {
                stop();
            }
        }, { threshold: 0 }).observe(hero);
    }

    document.addEventListener("visibilitychange", function () {
        if (document.hidden) {
            stop();
        } else {
            start();
        }
    });

    resize();
    render();
    start();

    /* Expose a tiny hook for the page (e.g. to feed the line from a button) */
    window.__cell = {
        feed: function () { return spawn(true); }
    };

})();
