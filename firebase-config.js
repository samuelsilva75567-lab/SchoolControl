// ==========================================
// SCHOOLCONTROL - CONFIGURAÇÃO FIREBASE FIRESTORE (SDK MODULAR)
// ==========================================

import { initializeApp } from "https://www.gstatic.com/firebasejs/10.14.1/firebase-app.js";
import {
  getFirestore,
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  deleteDoc,
  query,
  where,
  onSnapshot,
  writeBatch
} from "https://www.gstatic.com/firebasejs/10.14.1/firebase-firestore.js";

const firebaseConfig = {
  apiKey: "AIzaSyDn2FVO781AKaxH2Q4zQyIvFOyAf1o9wgc",
  authDomain: "firestore-database-5a4db.firebaseapp.com",
  projectId: "firestore-database-5a4db",
  storageBucket: "firestore-database-5a4db.firebasestorage.app",
  messagingSenderId: "398218599583",
  appId: "1:398218599583:web:f00768325203b940c296aa",
  measurementId: "G-6E7ZCK74N2"
};

let db = null;
let ativo = false;

try {
  const app = initializeApp(firebaseConfig);
  db = getFirestore(app);
  ativo = true;
} catch (erro) {
  console.warn("Falha ao inicializar o Firebase (modo local ativo):", erro);
  ativo = false;
}

window.firebaseAtivo = ativo;
window.firebaseDB = db;
window.firebaseFirestore = {
  collection,
  doc,
  getDoc,
  getDocs,
  setDoc,
  deleteDoc,
  query,
  where,
  onSnapshot,
  writeBatch
};

window.dispatchEvent(new CustomEvent("schoolcontrol:firebase-ready", { detail: { ativo } }));
