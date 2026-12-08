import { SerialPort } from "serialport";
const p = new SerialPort({ path: process.argv[2] ?? "/dev/cu.usbserial-0001", baudRate: 9600, autoOpen: false });
await new Promise((o, n) => p.open((e) => (e ? n(e) : o())));
const t0 = Date.now(); const L = (s) => console.log(String(Date.now() - t0).padStart(5), s);
p.on("data", (d) => L("rx " + [...d].map((x) => x.toString(16).padStart(2, "0")).join(" ")));
const w = (ms) => new Promise((r) => setTimeout(r, ms));
await w(400);
for (let i = 0; i < 3; i++) { await new Promise((r) => p.write(Buffer.from([0]), () => p.drain(r))); L("tx 00"); await w(400); }
await w(1500); p.close(); 
