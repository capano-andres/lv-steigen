// src/firebase.js
import { initializeApp } from "firebase/app";
import { getAuth } from "firebase/auth";
import { getFirestore } from "firebase/firestore";
import { getStorage } from "firebase/storage";

const firebaseConfig = {
  apiKey: import.meta.env.VITE_FIREBASE_API_KEY,
  authDomain: import.meta.env.VITE_FIREBASE_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_FIREBASE_PROJECT_ID,
  storageBucket: import.meta.env.VITE_FIREBASE_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_FIREBASE_MESSAGING_SENDER_ID,
  appId: import.meta.env.VITE_FIREBASE_APP_ID
};

console.log(firebaseConfig)

// Inicializar Firebase
const app = initializeApp(firebaseConfig);

// Instancia principal de Auth (para sesiones normales)
export const auth = getAuth(app);

// Crear una segunda instancia de Firebase para creación de usuarios
const secondaryApp = initializeApp(firebaseConfig, "secondary");
export const secondaryAuth = getAuth(secondaryApp);

// Firestore y Storage
export const db = getFirestore(app);
export const storage = getStorage(app);

// --- Catálogo de imágenes de platos (proyecto Firebase compartido entre clientes del template) ---
const catalogConfig = {
  apiKey: import.meta.env.VITE_CATALOGO_API_KEY,
  authDomain: import.meta.env.VITE_CATALOGO_AUTH_DOMAIN,
  projectId: import.meta.env.VITE_CATALOGO_PROJECT_ID,
  storageBucket: import.meta.env.VITE_CATALOGO_STORAGE_BUCKET,
  messagingSenderId: import.meta.env.VITE_CATALOGO_MESSAGING_SENDER_ID,
  appId: import.meta.env.VITE_CATALOGO_APP_ID
};
const catalogApp = initializeApp(catalogConfig, "catalogo");
export const catalogDb = getFirestore(catalogApp);
export const catalogStorage = getStorage(catalogApp);

export { app };
