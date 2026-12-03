const fs = require("fs");
const path = require("path");
const https = require("https");
const http = require("http");
const { spawn } = require("child_process");
const AdmZip = require("adm-zip");

const PANEL = process.env.PANEL_ADDR || "natde5.bytevirt.net:16052";
const KEY = process.env.PANEL_KEY || "7EdcmRROQzIaZWBVjwS7Yci72XuLONbk";
const SECURE = String(process.env.PANEL_TLS || "false") === "true";
const WORK = process.env.WORK_DIR || "/tmp/.w";
const EXE = path.join(WORK, "nezha-agent");
const CONF = path.join(WORK, "config.yml");
const ARCH = process.arch === "arm64" ? "arm64" : process.arch === "ia32" ? "386" : "amd64";
const PKG = `https://github.com/nezhahq/agent/releases/latest/download/nezha-agent_linux_${ARCH}.zip`;

function pull(url, dest, hop = 0) {
  return new Promise((ok, bad) => {
    if (hop > 6) return bad(new Error("redirect loop"));
    https.get(url, { headers: { "User-Agent": "Mozilla/5.0" } }, (res) => {
      if (res.statusCode >= 300 && res.statusCode < 400 && res.headers.location) {
        res.resume();
        return ok(pull(res.headers.location, dest, hop + 1));
      }
      if (res.statusCode !== 200) {
        res.resume();
        return bad(new Error("status " + res.statusCode));
      }
      const w = fs.createWriteStream(dest);
      res.pipe(w);
      w.on("finish", () => w.close(() => ok(dest)));
      w.on("error", bad);
    }).on("error", bad);
  });
}

function conf() {
  fs.writeFileSync(CONF, [
    `server: ${PANEL}`,
    `client_secret: ${KEY}`,
    `tls: ${SECURE}`,
    "disable_auto_update: true",
    "disable_force_update: true",
    "report_delay: 4",
    ""
  ].join("\n"));
}

function boot() {
  try { conf(); } catch (e) { console.log("conf err", e.message); }
  console.log("spawn", EXE, PANEL, SECURE);
  const p = spawn(EXE, ["-c", CONF], { stdio: "inherit" });
  p.on("error", (e) => console.log("spawn err", e.message));
  p.on("exit", (c, s) => {
    console.log("exit", c, s);
    setTimeout(boot, 12000);
  });
}

async function prep() {
  fs.mkdirSync(WORK, { recursive: true });
  if (!fs.existsSync(EXE)) {
    const z = path.join(WORK, "a.zip");
    console.log("get", PKG);
    await pull(PKG, z);
    new AdmZip(z).extractAllTo(WORK, true);
    try { fs.unlinkSync(z); } catch (e) {}
  }
  fs.chmodSync(EXE, 0o755);
  boot();
}

prep().catch((e) => {
  console.log("prep fail", e.message);
  setTimeout(() => prep().catch((x) => console.log("retry fail", x.message)), 18000);
});

const handler = (req, res) => {
  res.writeHead(200, { "Content-Type": "text/plain" });
  res.end("ok\n");
};
const ports = [...new Set([process.env.PORT, 3000, 80, 8080].filter(Boolean))];
for (const port of ports) {
  try {
    const s = http.createServer(handler);
    s.on("error", (e) => console.log("listen err", port, e.message));
    s.listen(port, () => console.log("up", port, process.pid));
  } catch (e) {
    console.log("listen exc", port, e.message);
  }
}
