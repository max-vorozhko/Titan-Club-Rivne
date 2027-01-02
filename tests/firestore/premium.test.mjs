// Titan Premium: premium/{сезон}/members/{athleteId} і birthdays/{athleteId}
import { initializeTestEnvironment, assertSucceeds, assertFails } from "@firebase/rules-unit-testing";
import { readFileSync } from "fs";
import { doc, getDoc, getDocs, collection, setDoc, updateDoc, deleteDoc, serverTimestamp } from "firebase/firestore";
const env = await initializeTestEnvironment({ projectId: "demo-titan", firestore: { rules: readFileSync(new URL("../../firestore.rules", import.meta.url), "utf8"), host: "127.0.0.1", port: 8080 } });
const Y = new Date().getUTCFullYear();
const mine = `premium/${Y}/members/a1`;
const other = `premium/${Y}/members/a2`;
const fee = { since: 1, paid: [1], given: ["5"], updatedBy: "adm@x.com" };
const reseed = async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (c) => {
    const db = c.firestore();
    await setDoc(doc(db, "admins/adm@x.com"), { role: "admin" });
    await setDoc(doc(db, "logins/u1"), { email: "ira@x.com", displayName: "Ira", nick: "", athleteId: "a1", createdAt: new Date(), lastSeen: new Date() });
    await setDoc(doc(db, "logins/u2"), { email: "free@x.com", displayName: "Free", nick: "", createdAt: new Date(), lastSeen: new Date() });
    for (const p of [mine, other]) await setDoc(doc(db, p), { ...fee, updatedAt: new Date() });
    await setDoc(doc(db, "birthdays/a2"), { d: 5, m: 3, updatedAt: new Date() });
    await setDoc(doc(db, "athletes/a3"), { name: "Test", persona: "p", emoji: "e", active: true, updatedAt: new Date() });
    await setDoc(doc(db, "invites/free@x.com"), { athleteId: "a3", by: "adm@x.com", at: new Date() });
  });
};
const google = (uid, email) => env.authenticatedContext(uid, { email, email_verified: true, firebase: { sign_in_provider: "google.com" } }).firestore();
const member = () => google("u1", "ira@x.com");
const free = () => google("u2", "free@x.com");
const admin = () => google("adm", "adm@x.com");
const anon = () => env.authenticatedContext("anon1", { firebase: { sign_in_provider: "anonymous" } }).firestore();
const put = (db, path, o) => setDoc(doc(db, path), { ...o, updatedAt: serverTimestamp() });

const cases = [
  ["member reads own fees", () => getDoc(doc(member(), mine)), true],
  ["member reads own missing doc (next season)", () => getDoc(doc(member(), `premium/${Y + 1}/members/a1`)), true],
  ["member can't read another's fees", () => getDoc(doc(member(), other)), false],
  ["member can't list fees", () => getDocs(collection(member(), `premium/${Y}/members`)), false],
  ["unlinked user can't read fees", () => getDoc(doc(free(), mine)), false],
  ["anonymous can't read fees", () => getDoc(doc(anon(), mine)), false],
  ["member can't mark own fee paid", () => put(member(), mine, { ...fee, paid: [1, 2] }), false],
  ["member can't delete own fees", () => deleteDoc(doc(member(), mine)), false],
  ["admin lists fees", () => getDocs(collection(admin(), `premium/${Y}/members`)), true],
  ["admin saves fees", () => put(admin(), mine, { ...fee, paid: [1, 2, 3], given: ["5", "km1000"] }), true],
  ["admin deletes fees", () => deleteDoc(doc(admin(), mine)), true],
  ["admin: bad month rejected", () => put(admin(), mine, { ...fee, paid: [13] }), false],
  ["admin: unknown reward rejected", () => put(admin(), mine, { ...fee, given: ["car"] }), false],
  ["admin: extra field rejected", () => put(admin(), mine, { ...fee, note: "x" }), false],
  ["admin: foreign updatedBy rejected", () => put(admin(), mine, { ...fee, updatedBy: "z@x.com" }), false],

  ["member saves own birthday", () => put(member(), "birthdays/a1", { d: 12, m: 7 }), true],
  ["member reads own birthday", () => getDoc(doc(member(), "birthdays/a1")), true],
  ["member can't read another's birthday", () => getDoc(doc(member(), "birthdays/a2")), false],
  ["member can't write another's birthday", () => put(member(), "birthdays/a2", { d: 1, m: 1 }), false],
  ["bad day rejected", () => put(member(), "birthdays/a1", { d: 40, m: 7 }), false],
  ["birth year not stored", () => put(member(), "birthdays/a1", { d: 1, m: 7, y: 1990 }), false],
  ["unlinked user can't write birthday", () => put(free(), "birthdays/a1", { d: 1, m: 1 }), false],
  ["anonymous can't read birthdays", () => getDocs(collection(anon(), "birthdays")), false],
  ["admin lists birthdays", () => getDocs(collection(admin(), "birthdays")), true],

  ["invited reads own invite", () => getDoc(doc(free(), "invites/free@x.com")), true],
  ["other user can't read invite", () => getDoc(doc(member(), "invites/free@x.com")), false],
  ["anonymous can't list invites", () => getDocs(collection(anon(), "invites")), false],
  ["user can't create own invite", () => setDoc(doc(free(), "invites/free@x.com"), { athleteId: "a1", by: "adm@x.com", at: serverTimestamp() }), false],
  ["admin creates invite", () => setDoc(doc(admin(), "invites/new@x.com"), { athleteId: "a3", by: "adm@x.com", at: serverTimestamp() }), true],
  ["admin: uppercase email rejected", () => setDoc(doc(admin(), "invites/New@x.com"), { athleteId: "a3", by: "adm@x.com", at: serverTimestamp() }), false],
  ["admin: missing athlete rejected", () => setDoc(doc(admin(), "invites/new@x.com"), { athleteId: "zz", by: "adm@x.com", at: serverTimestamp() }), false],
  ["invited links self", () => updateDoc(doc(free(), "logins/u2"), { athleteId: "a3", linkedBy: "adm@x.com", linkedAt: serverTimestamp() }), true],
  ["invited can't pick another athlete", () => updateDoc(doc(free(), "logins/u2"), { athleteId: "a1", linkedBy: "adm@x.com", linkedAt: serverTimestamp() }), false],
  ["linked member can't relink", () => updateDoc(doc(member(), "logins/u1"), { athleteId: "a3", linkedBy: "adm@x.com", linkedAt: serverTimestamp() }), false],
  ["no invite, no self link", () => updateDoc(doc(google("u3", "no@x.com"), "logins/u2"), { athleteId: "a3", linkedBy: "adm@x.com", linkedAt: serverTimestamp() }), false],
];

let failed = 0;
for (const [name, run, ok] of cases) {
  await reseed();
  try {
    await (ok ? assertSucceeds(run()) : assertFails(run()));
    console.log("✓", name);
  } catch (e) {
    failed++;
    console.log("✗", name, e.message);
  }
}
await env.cleanup();
console.log(`${cases.length - failed}/${cases.length}`);
process.exit(failed ? 1 : 0);
