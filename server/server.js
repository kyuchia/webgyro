const { Server: WSServer } = require("ws");
const { Client: OSCClient } = require("node-osc");
const http = require("http");
const fs = require("fs");
const path = require("path");

const VERBOSE = process.argv.includes("--verbose");
const WS_PORT  = parseInt(process.env.WS_PORT)  || 8080;
const OSC_HOST = process.env.OSC_HOST            || "127.0.0.1";
const OSC_PORT = parseInt(process.env.OSC_PORT)  || 8000;

const MIME = {
    ".html":"text/html",".css":"text/css",".js":"application/javascript",
    ".json":"application/json",".png":"image/png",".svg":"image/svg+xml",
    ".ico":"image/x-icon",".webmanifest":"application/manifest+json"
};

const CLIENT_DIR = path.resolve(__dirname, "..", "client");
const CLIENT_REAL = fs.realpathSync(CLIENT_DIR);

const SECURITY_HEADERS = {
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "no-referrer",
    "Content-Security-Policy": [
        "default-src 'self'",
        "script-src 'self' 'unsafe-inline'",
        "style-src 'self' 'unsafe-inline' https://fonts.googleapis.com",
        "font-src https://fonts.gstatic.com",
        "img-src 'self' data:",
        "connect-src 'self' ws: wss:",
        "manifest-src 'self'",
        "object-src 'none'",
        "base-uri 'none'",
        "form-action 'none'",
        "frame-ancestors 'none'"
    ].join("; ")
};

const httpServer = http.createServer({ connectionsCheckingInterval: 2000 }, (req, res) => {
    for (const [k, v] of Object.entries(SECURITY_HEADERS)) res.setHeader(k, v);
    if (req.method !== "GET" && req.method !== "HEAD") {
        res.writeHead(405, { "Allow": "GET, HEAD" }); res.end("Method not allowed"); return;
    }
    let url;
    try { url = decodeURIComponent(req.url.split("?")[0]); }
    catch { res.writeHead(400); res.end("Bad request"); return; }
    if (url.includes("\0")) { res.writeHead(400); res.end("Bad request"); return; }
    if (url === "/") url = "/index.html";
    const filePath = path.resolve(CLIENT_DIR, "." + url);
    if (!filePath.startsWith(CLIENT_DIR + path.sep)) {
        res.writeHead(403); res.end("Forbidden"); return;
    }
    if (path.relative(CLIENT_DIR, filePath).split(path.sep).some((s) => s.startsWith("."))) {
        res.writeHead(404); res.end("Not found"); return;
    }
    const ext = path.extname(filePath).toLowerCase();
    fs.realpath(filePath, (err, realPath) => {
        if (err || !realPath.startsWith(CLIENT_REAL + path.sep)) {
            res.writeHead(404); res.end("Not found"); return;
        }
        fs.readFile(realPath, (err, data) => {
            if (err) { res.writeHead(404); res.end("Not found"); return; }
            res.writeHead(200, { "Content-Type": MIME[ext] || "text/plain", "Cache-Control": "no-cache" });
            res.end(data);
        });
    });
});
httpServer.headersTimeout = 10000;
httpServer.requestTimeout = 15000;

const wss = new WSServer({ server: httpServer, maxPayload: 4096 });
const oscClient = new OSCClient(OSC_HOST, OSC_PORT);
let clientCount = 0;

const MAX_CLIENTS = 32;
const MAX_MSGS_PER_SEC = 250;
const IDLE_TIMEOUT_MS = 60000;

const PREFIX_RE = /^(\/[A-Za-z0-9_.\-]+)+$/;
const DEFAULT_PREFIX = "/webgyro";
const toFloat = (v) => ({ type: "float", value: Number.isFinite(v) ? v : 0 });
const vec3 = (obj, keys) =>
    obj && typeof obj === "object" ? keys.map((k) => toFloat(obj[k])) : null;

function sanitizePrefix(p) {
    if (typeof p !== "string") return DEFAULT_PREFIX;
    p = p.trim();
    if (!p.startsWith("/")) p = "/" + p;
    p = p.replace(/\/+$/, "");
    return PREFIX_RE.test(p) ? p : DEFAULT_PREFIX;
}

function sendVec(pfx, name, vals, keys) {
    oscClient.send(`${pfx}/${name}`, ...vals);
    keys.forEach((k, i) => oscClient.send(`${pfx}/${name}/${k}`, vals[i]));
}

wss.on("connection", (ws, req) => {
    ws.on("error", (e) => console.error(`  WebSocket error:`, e.message));
    if (wss.clients.size > MAX_CLIENTS) {
        console.warn(`Rejected connection: ${MAX_CLIENTS} clients already connected`);
        ws.close(1013, "Server busy");
        return;
    }

    const id = ++clientCount;
    const fwd = req.headers["x-forwarded-for"];
    console.log(`Client #${id} connected from ${req.socket.remoteAddress}` +
        (fwd ? ` (X-Forwarded-For: ${String(fwd).slice(0, 100)})` : ""));

    const idleTimer = setTimeout(() => ws.terminate(), IDLE_TIMEOUT_MS);
    let windowStart = Date.now(), windowCount = 0, kicked = false;

    ws.on("message", (raw) => {
        if (kicked) return;
        idleTimer.refresh();
        const now = Date.now();
        if (now - windowStart >= 1000) { windowStart = now; windowCount = 0; }
        if (++windowCount > MAX_MSGS_PER_SEC) {
            if (windowCount > MAX_MSGS_PER_SEC * 4) {
                kicked = true;
                console.warn(`  [#${id}] Message flood, disconnecting`);
                ws.terminate();
            }
            return;
        }

        let msg;
        try { msg = JSON.parse(raw.toString()); }
        catch (e) {
            if (VERBOSE) console.error(`  [#${id}] Bad JSON:`, e.message);
            return;
        }
        if (!msg || typeof msg !== "object" || Array.isArray(msg)) return;
        const pfx = sanitizePrefix(msg.prefix);

        try {
            const ABG = ["alpha", "beta", "gamma"], XYZ = ["x", "y", "z"];

            const o = vec3(msg.orientation, ABG);
            if (o) {
                sendVec(pfx, "orientation", o, ABG);
                if (VERBOSE) console.log(`  [#${id}] orient ${o.map((a) => a.value).join(" ")}`);
            }
            const a = vec3(msg.acceleration, XYZ);
            if (a) {
                sendVec(pfx, "acceleration", a, XYZ);
                if (VERBOSE) console.log(`  [#${id}] accel ${a.map((v) => v.value).join(" ")}`);
            }
            const r = vec3(msg.rotationRate, ABG);
            if (r) {
                sendVec(pfx, "rotationRate", r, ABG);
                if (VERBOSE) console.log(`  [#${id}] rot ${r.map((v) => v.value).join(" ")}`);
            }

            if (msg.shake !== undefined) {
                const s = msg.shake ? 1 : 0;
                oscClient.send(`${pfx}/shake`, s);
                if (s && VERBOSE) console.log(`  [#${id}] SHAKE`);
            }

            if (msg.pad && Number.isInteger(msg.pad.id) && msg.pad.id >= 1 && msg.pad.id <= 8) {
                const v = msg.pad.value ? 1 : 0;
                oscClient.send(`${pfx}/pad/${msg.pad.id}`, v);
                if (VERBOSE) console.log(`  [#${id}] pad/${msg.pad.id} = ${v}`);
            }

            oscClient.send(`${pfx}/client`, id);
        } catch (e) {
            console.error(`  [#${id}] OSC send error:`, e.message);
        }
    });

    ws.on("close", () => {
        clearTimeout(idleTimer);
        console.log(`Client #${id} disconnected`);
    });
});

httpServer.listen(WS_PORT, "0.0.0.0", () => {
    console.log(`\n  WebGyro Server`);
    console.log(`  WebSocket + HTTP: http://0.0.0.0:${WS_PORT}`);
    console.log(`  OSC target:       ${OSC_HOST}:${OSC_PORT}`);
    console.log(`  Verbose:          ${VERBOSE}\n`);
    const nets = require("os").networkInterfaces();
    for (const name of Object.keys(nets)) {
        for (const net of nets[name]) {
            if (net.family === "IPv4" && !net.internal) {
                console.log(`  Open on phone: http://${net.address}:${WS_PORT}`);
            }
        }
    }
    console.log("");
});
