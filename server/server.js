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

const httpServer = http.createServer((req, res) => {
    let url;
    try { url = decodeURIComponent(req.url.split("?")[0]); }
    catch { res.writeHead(400); res.end("Bad request"); return; }
    if (url.includes("\0")) { res.writeHead(400); res.end("Bad request"); return; }
    if (url === "/") url = "/index.html";
    const filePath = path.resolve(CLIENT_DIR, "." + url);
    if (!filePath.startsWith(CLIENT_DIR + path.sep)) {
        res.writeHead(403); res.end("Forbidden"); return;
    }
    const ext = path.extname(filePath).toLowerCase();
    fs.readFile(filePath, (err, data) => {
        if (err) { res.writeHead(404); res.end("Not found"); return; }
        res.writeHead(200, { "Content-Type": MIME[ext] || "text/plain", "Cache-Control": "no-cache" });
        res.end(data);
    });
});

const wss = new WSServer({ server: httpServer, maxPayload: 4096 });
const oscClient = new OSCClient(OSC_HOST, OSC_PORT);
let clientCount = 0;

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
    const id = ++clientCount;
    const ip = req.headers["x-forwarded-for"] || req.socket.remoteAddress;
    console.log(`Client #${id} connected from ${ip}`);

    ws.on("message", (raw) => {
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

    ws.on("close", () => console.log(`Client #${id} disconnected`));
    ws.on("error", (e) => console.error(`  [#${id}] Error:`, e.message));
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
