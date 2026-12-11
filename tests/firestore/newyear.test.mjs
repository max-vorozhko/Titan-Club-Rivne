// Новорічний забіг 1 січня: nyRun/{рік}/regs/{id} і лічильники номерів nyRun/{рік}
// Терміни реєстрації в правилах — до кінця 22 (з медаллю) і 31 грудня 2026 за Києвом; тест розрахований на запуск до 22.12.
import { initializeTestEnvironment, assertSucceeds, assertFails } from "@firebase/rules-unit-testing";
import { readFileSync } from "fs";
import { doc, getDoc, getDocs, collection, query, where, setDoc, updateDoc, deleteDoc, serverTimestamp } from "firebase/firestore";
const env = await initializeTestEnvironment({ projectId: "demo-titan", firestore: { rules: readFileSync(new URL("../../firestore.rules", import.meta.url), "utf8"), host: "127.0.0.1", port: 8080 } });
const now = serverTimestamp();
const REGS = "nyRun/2027/regs";
const base = { name: "Ірина Поліщук", phone: "+380 67 123 45 67", birth: "1990-05-14", sos: "Олег, +380501112233", dist: "27", pkg: "medal", agree: true };
const reseed = async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (c) => {
    const db = c.firestore();
    await setDoc(doc(db, "admins/adm@x.com"), { role: "admin" });
    await setDoc(doc(db, `${REGS}/r1`), { ...base, uid: "u1", createdAt: new Date() });
    await setDoc(doc(db, `${REGS}/r2`), { ...base, uid: "u2", name: "Саша", createdAt: new Date() });
    await setDoc(doc(db, `${REGS}/rpaid`), { ...base, uid: "u1", name: "Оплачений", paid: true, bib: 1, createdAt: new Date() });
  });
};
const anon = (uid) => env.authenticatedContext(uid, { firebase: { sign_in_provider: "anonymous" } }).firestore();
const admin = () => env.authenticatedContext("adm", { email: "adm@x.com", email_verified: true, firebase: { sign_in_provider: "google.com" } }).firestore();
const stranger = () => env.authenticatedContext("g1", { email: "who@x.com", email_verified: true, firebase: { sign_in_provider: "google.com" } }).firestore();
const create = (db, uid, o) => setDoc(doc(db, `${REGS}/n-${Math.random().toString(36).slice(2)}`), { ...base, uid, createdAt: now, ...o });
const mark = (db, id, o) => updateDoc(doc(db, `${REGS}/${id}`), { updatedBy: "adm@x.com", updatedAt: now, ...o });

const cases = [
  ["participant registers (27 km, medal)", () => create(anon("u1"), "u1", {}), true],
  ["participant registers (10 km, base, social)", () => create(anon("u1"), "u1", { dist: "10", pkg: "base", social: "@ira" }), true],
  ["unauthenticated can't register", () => setDoc(doc(env.unauthenticatedContext().firestore(), `${REGS}/x`), { ...base, uid: "u1", createdAt: now }), false],
  ["can't register for another uid", () => create(anon("u1"), "u9", {}), false],
  ["wrong year rejected", () => setDoc(doc(anon("u1"), "nyRun/2028/regs/x"), { ...base, uid: "u1", createdAt: now }), false],
  ["wrong distance rejected", () => create(anon("u1"), "u1", { dist: "42" }), false],
  ["wrong package rejected", () => create(anon("u1"), "u1", { pkg: "vip" }), false],
  ["without agreement rejected", () => create(anon("u1"), "u1", { agree: false }), false],
  ["bad phone rejected", () => create(anon("u1"), "u1", { phone: "дзвоніть" }), false],
  ["bad birth date rejected", () => create(anon("u1"), "u1", { birth: "14.05.1990" }), false],
  ["short name rejected", () => create(anon("u1"), "u1", { name: "І" }), false],
  ["missing emergency contact rejected", () => create(anon("u1"), "u1", { sos: "" }), false],
  ["participant can't set paid on create", () => create(anon("u1"), "u1", { paid: true }), false],
  ["participant can't set bib on create", () => create(anon("u1"), "u1", { bib: 7 }), false],
  ["client time instead of server time rejected", () => create(anon("u1"), "u1", { createdAt: new Date() }), false],

  ["participant reads own registrations (query by uid)", () => getDocs(query(collection(anon("u1"), REGS), where("uid", "==", "u1"))), true],
  ["participant gets own registration", () => getDoc(doc(anon("u1"), `${REGS}/r1`)), true],
  ["participant can't read another's registration", () => getDoc(doc(anon("u1"), `${REGS}/r2`)), false],
  ["participant can't list all registrations", () => getDocs(collection(anon("u1"), REGS)), false],
  ["non-admin google user can't list", () => getDocs(collection(stranger(), REGS)), false],
  ["participant can't mark own registration paid", () => updateDoc(doc(anon("u1"), `${REGS}/r1`), { paid: true }), false],
  ["participant can't edit own registration", () => updateDoc(doc(anon("u1"), `${REGS}/r1`), { dist: "10" }), false],
  ["participant cancels own unpaid registration", () => deleteDoc(doc(anon("u1"), `${REGS}/r1`)), true],
  ["participant can't cancel a paid registration", () => deleteDoc(doc(anon("u1"), `${REGS}/rpaid`)), false],
  ["participant can't cancel another's registration", () => deleteDoc(doc(anon("u1"), `${REGS}/r2`)), false],

  ["admin lists all registrations", () => getDocs(collection(admin(), REGS)), true],
  ["admin marks paid with bib", () => mark(admin(), "r1", { paid: true, paidAt: now, bib: 2 }), true],
  ["admin marks kit given", () => mark(admin(), "r1", { kit: true }), true],
  ["admin adds a note", () => mark(admin(), "r1", { note: "оплатив готівкою" }), true],
  ["admin clears paid and bib", () => mark(admin(), "rpaid", { paid: false, paidAt: null, bib: null }), true],
  ["admin can't change participant's data", () => mark(admin(), "r1", { name: "Інше ім'я" }), false],
  ["admin update without updatedBy rejected", () => updateDoc(doc(admin(), `${REGS}/r1`), { paid: true, updatedAt: now }), false],
  ["admin update with someone else's email rejected", () => mark(admin(), "r1", { paid: true, updatedBy: "who@x.com" }), false],
  ["bib out of range rejected", () => mark(admin(), "r1", { bib: 1000 }), false],
  ["too long note rejected", () => mark(admin(), "r1", { note: "x".repeat(201) }), false],
  ["admin deletes a registration", () => deleteDoc(doc(admin(), `${REGS}/r2`)), true],
  ["non-admin google user can't mark paid", () => updateDoc(doc(stranger(), `${REGS}/r1`), { paid: true, updatedBy: "who@x.com", updatedAt: now }), false],

  ["admin updates bib counters", () => setDoc(doc(admin(), "nyRun/2027"), { n27: 3, n10: 1, updatedAt: now }), true],
  ["admin reads bib counters", () => getDoc(doc(admin(), "nyRun/2027")), true],
  ["participant can't read bib counters", () => getDoc(doc(anon("u1"), "nyRun/2027")), false],
  ["participant can't write bib counters", () => setDoc(doc(anon("u1"), "nyRun/2027"), { n27: 0, n10: 0, updatedAt: now }), false],
  ["counter with extra field rejected", () => setDoc(doc(admin(), "nyRun/2027"), { n27: 3, n10: 1, x: 1, updatedAt: now }), false],
];

let failed = 0;
for (const [name, run, expect] of cases) {
  await reseed();
  try {
    await (expect ? assertSucceeds(run()) : assertFails(run()));
    console.log("  ✓", name);
  } catch (e) {
    failed++;
    console.log("  ✗", name, "—", e.message.split("\n")[0]);
  }
}
await env.cleanup();
console.log(failed ? `\n${failed} з ${cases.length} не пройшли` : `\nУсі ${cases.length} сценаріїв пройшли`);
process.exit(failed ? 1 : 0);
