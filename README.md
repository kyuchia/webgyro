# WebGyro

A browser-based OSC controller that streams phone sensor data (gyroscope, accelerometer, and rotation rate) via WebSocket to a Node.js server, which converts the data into OSC messages.

> Developed following *Seascape Serenity* (ICMC 2025) as a free, web-based alternative to proprietary mobile sensor apps.

![WebGyro Interface](assets/preview.png)

## Architecture

```
Phone Browser ──WebSocket──▶ Node.js Server ──UDP/OSC──▶ Any OSC Receiver
  (sensors)                    (server.js)                 (DAW, VJ software,
  (pads)                                                    game engine, etc.)
```

## Quick Start

Requires [Node.js](https://nodejs.org/) v18.17+ (or v20.5+).

```bash
cd server
npm install
npm start
```

Open `http://<your-ip>:8080` on your phone (same Wi-Fi).

> **HTTPS note:** Mobile browsers may require HTTPS for sensor access, including Safari on iOS. Use `ngrok http 8080` to get a temporary HTTPS URL, open it on the phone, and leave **Server IP** empty so the app connects back through the same ngrok URL.

## Features

- Gyroscope, accelerometer, rotation rate, and shake detection
- Configurable OSC prefix and send interval (10–200 ms)
- 8 trigger pads with haptic feedback (where the browser supports vibration; not available on iOS Safari)
- Real-time 3D orientation visualization
- Lock mode to prevent accidental changes to settings during performance
- Responsive design with safe-area support
- Standalone display mode when added to the home screen

## OSC Output

All messages use a configurable prefix (default `/webgyro`):

| Address | Arguments |
|---|---|
| `.../orientation` | alpha, beta, gamma |
| `.../acceleration` | x, y, z |
| `.../rotationRate` | alpha, beta, gamma |
| `.../shake` | 0 or 1 |
| `.../pad/1` – `.../pad/8` | 0 or 1 |
| `.../client` | connection ID (int), sent with every message |

Each axis is also sent individually (e.g. `.../orientation/alpha`).

## Server Options

| Environment Variable | Default | Description |
|---|---|---|
| `WS_PORT` | 8080 | Server port |
| `OSC_HOST` | 127.0.0.1 | OSC target IP |
| `OSC_PORT` | 8000 | OSC target port |

```bash
OSC_HOST=192.168.1.50 OSC_PORT=9000 npm start
npm run dev  # verbose logging
```

## Project Structure

```
├── index.html            ← Redirect to client/
├── assets/
│   └── preview.png
├── client/
│   ├── index.html        ← Single-file PWA
│   └── manifest.json
├── server/
│   ├── server.js         ← WebSocket → OSC bridge
│   └── package.json
└── README.md
```

## Reference

Yu-Chia Kuo, Sin-Yu Deng, and Tak-Cheung Hui. 2025. "Seascape Serenity: Unveiling the Underwater Soundscape." In *International Computer Music Conference*, pp. 575–581. [[PDF]](https://drive.google.com/file/d/1xEVDE63kPeoUVNGVFWgiL136vRAw5iuZ/view)
