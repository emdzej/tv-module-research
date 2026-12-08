import { SerialPort } from "serialport";
const p = new SerialPort({ path: "/dev/cu.usbserial-0001", baudRate: 9600, autoOpen: false });
await new Promise((o, n) => p.open((e) => (e ? n(e) : o())));
const t0 = Date.now(); const L = (s) => console.log(String(Date.now() - t0).padStart(5), s);
p.on("data", (d) => L("rx " + [...d].map((x) => x.toString(16).padStart(2, "0")).join(" ")));
const w = (ms) => new Promise((r) => setTimeout(r, ms));
for (const [dtr, rts] of [[true,true],[false,true],[true,false],[false,false]]) {
  await new Promise((r) => p.set({ dtr, rts }, r)); await w(300);
  L(`dtr=${dtr} rts=${rts}: tx 00`); await new Promise((r) => p.write(Buffer.from([0]), () => p.drain(r))); await w(500);
}
await new Promise((r) => p.get((e, s) => { L("modem " + JSON.stringify(s)); r(); }));
p.close();
