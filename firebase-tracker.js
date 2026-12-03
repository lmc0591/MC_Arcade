// =====================================================================
//  Firebase 활동 로그 (Google Analytics + Firestore)
//  - index.html 의 게임 코드가 FBTrack.log("game_start"/"game_end", {...}) 를 부르면
//    여기서 Analytics 이벤트와 Firestore "events" 문서로 보냅니다.
//  - 아래 firebaseConfig 를 Firebase 콘솔에서 복사한 값으로 바꾸기 전까지는
//    아무것도 보내지 않습니다 (사이트는 평소처럼 동작).
//  - 웹용 Firebase 설정값은 공개되어도 되는 값입니다. 보안은 Firestore 규칙이 담당합니다.
// =====================================================================

const SDK = "https://www.gstatic.com/firebasejs/13.4.0";

// ▼▼▼ Firebase 콘솔 > 프로젝트 설정 > 내 앱 > SDK 설정 및 구성 > "구성" 값을 붙여넣으세요 ▼▼▼
const firebaseConfig = {
  apiKey: "AIzaSyDa127a0AG4StuWUbl5IVvbD1ZJNzQaXsc",
  authDomain: "rhythm-8f189.firebaseapp.com",
  projectId: "rhythm-8f189",
  storageBucket: "rhythm-8f189.firebasestorage.app",
  messagingSenderId: "546520305495",
  appId: "1:546520305495:web:54871681d0ff75cbecb812",
  measurementId: "G-1G9MW88GS5"
};
// ▲▲▲ 여기까지 ▲▲▲

const USE_ANALYTICS = true;   // Google Analytics(GA4)로 보내기
const USE_FIRESTORE = true;   // Firestore "events" 컬렉션에 기록 남기기

const SITE = window.FB_SITE || "unknown";
const DEBUG = new URLSearchParams(location.search).has("debug"); // 주소 뒤에 ?debug=1 → Analytics DebugView 에 표시
const queued = (window.FBTrack && window.FBTrack.q) || [];
const configured = !firebaseConfig.apiKey.startsWith("PASTE");

const startTimes = {};
const sessionId = Math.random().toString(36).slice(2, 12);

function clean(params) {
  // Firestore 규칙에서 허용한 필드만, 허용한 형태로 정리
  const out = {};
  if (typeof params.gameId === "string") out.gameId = params.gameId.slice(0, 40);
  if (typeof params.mode === "string") out.mode = params.mode.slice(0, 20);
  if (typeof params.grade === "string") out.grade = params.grade.slice(0, 4);
  if (typeof params.score === "number" && isFinite(params.score)) {
    out.score = Math.min(100000000, Math.max(0, params.score));
  }
  return out;
}

async function main() {
  if (!configured) {
    console.info("[FBTrack] firebaseConfig 가 아직 비어 있어 활동 로그를 보내지 않습니다.");
    window.FBTrack = { log() {} };
    return;
  }

  const { initializeApp } = await import(`${SDK}/firebase-app.js`);
  const app = initializeApp(firebaseConfig);

  let sendAnalytics = () => {};
  if (USE_ANALYTICS && firebaseConfig.measurementId && !firebaseConfig.measurementId.includes("PASTE")) {
    const { getAnalytics, logEvent, isSupported } = await import(`${SDK}/firebase-analytics.js`);
    if (await isSupported()) {
      const analytics = getAnalytics(app);
      sendAnalytics = (name, p) => {
        const gaParams = { site: SITE };
        if (p.gameId) gaParams.game_id = p.gameId;
        if (p.mode) gaParams.mode = p.mode;
        if (p.grade) gaParams.grade = p.grade;
        if (p.score !== undefined) gaParams.score = p.score;
        if (p.durationSec !== undefined) gaParams.duration_sec = p.durationSec;
        if (DEBUG) gaParams.debug_mode = true;
        logEvent(analytics, name, gaParams);
      };
    }
  }

  let sendFirestore = async () => {};
  if (USE_FIRESTORE) {
    const { getAuth, signInAnonymously } = await import(`${SDK}/firebase-auth.js`);
    const { getFirestore, collection, addDoc, serverTimestamp } = await import(`${SDK}/firebase-firestore.js`);
    const auth = getAuth(app);
    const db = getFirestore(app);
    const ready = signInAnonymously(auth).catch(e => {
      console.warn("[FBTrack] 익명 로그인 실패 (콘솔에서 익명 로그인을 켰는지 확인):", e.code || e);
      return null;
    });
    sendFirestore = async (type, p) => {
      const cred = await ready;
      if (!cred) return;
      const doc = { site: SITE, type, uid: cred.user.uid, sessionId, createdAt: serverTimestamp(), ...p };
      try {
        await addDoc(collection(db, "events"), doc);
      } catch (e) {
        console.warn("[FBTrack] Firestore 기록 실패 (보안 규칙 확인):", e.code || e);
      }
    };
  }

  function log(type, params = {}) {
    if (!["page_view", "game_start", "game_end"].includes(type)) return;
    const p = clean(params);
    const key = (p.gameId || "") + "|" + (p.mode || "");
    if (type === "game_start") startTimes[key] = Date.now();
    if (type === "game_end" && startTimes[key]) {
      p.durationSec = Math.min(86400, Math.round((Date.now() - startTimes[key]) / 1000));
      delete startTimes[key];
    }
    if (type !== "page_view") sendAnalytics(type, p); // page_view 는 Analytics 가 자동으로 수집
    sendFirestore(type, p);
  }

  window.FBTrack = { log };
  log("page_view");
  queued.forEach(args => log(...args));
}

main().catch(e => console.warn("[FBTrack] 초기화 실패:", e));
