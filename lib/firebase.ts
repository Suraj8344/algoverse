import { getApp, getApps, initializeApp } from "firebase/app";
import { getAuth, GoogleAuthProvider } from "firebase/auth";
import { getFirestore } from "firebase/firestore";

const firebaseConfig = {
  apiKey: "AIzaSyBEQbih1M9sIh24LLRC_sWz54Wv4RviCBg",
  authDomain: "unquitables.firebaseapp.com",
  projectId: "unquitables",
  storageBucket: "unquitables.firebasestorage.app",
  messagingSenderId: "19281811621",
  appId: "1:19281811621:web:aab6f67c2e2412fab8954c",
  measurementId: "G-LHV2R4END3",
};

const app = getApps().length ? getApp() : initializeApp(firebaseConfig);
export const auth = getAuth(app);
export const db = getFirestore(app);
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: "select_account" });
