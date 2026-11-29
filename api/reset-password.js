/* global process, Buffer */
// Vercel Serverless Function: restablece la contraseña de un usuario a "<usuario>2026".
// Solo pueden llamarla usuarios con rol "admin" o "visor" (se verifica su ID token de Firebase).
// Requiere la variable de entorno FIREBASE_SERVICE_ACCOUNT (JSON de la cuenta de servicio,
// en base64 o como JSON plano). NUNCA usar prefijo VITE_ para esta variable.
import { initializeApp, getApps, cert } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";

const SUFIJO_PASSWORD = "2026";

function getAdminApp() {
  if (getApps().length) return getApps()[0];
  const raw = process.env.FIREBASE_SERVICE_ACCOUNT;
  if (!raw) throw new Error("Falta la variable FIREBASE_SERVICE_ACCOUNT");
  const json = raw.trim().startsWith("{") ? raw : Buffer.from(raw, "base64").toString("utf8");
  return initializeApp({ credential: cert(JSON.parse(json)) });
}

async function getRolDelLlamador(db, decoded) {
  const byUid = await db.doc(`users/${decoded.uid}`).get();
  if (byUid.exists) return byUid.data().rol;
  // Fallback: igual que ProtectedRoute, buscar por email
  const snap = await db.collection("users").where("email", "==", decoded.email).limit(1).get();
  return snap.empty ? null : snap.docs[0].data().rol;
}

export default async function handler(req, res) {
  if (req.method !== "POST") {
    return res.status(405).json({ error: "Método no permitido" });
  }

  const authHeader = req.headers.authorization || "";
  const token = authHeader.startsWith("Bearer ") ? authHeader.slice(7) : null;
  if (!token) {
    return res.status(401).json({ error: "No autenticado" });
  }

  const { uid } = req.body || {};
  if (!uid || typeof uid !== "string") {
    return res.status(400).json({ error: "Falta el uid del usuario" });
  }

  try {
    const app = getAdminApp();
    const auth = getAuth(app);
    const db = getFirestore(app);

    let decoded;
    try {
      decoded = await auth.verifyIdToken(token);
    } catch {
      return res.status(401).json({ error: "Sesión inválida o vencida. Volvé a iniciar sesión." });
    }

    const rol = await getRolDelLlamador(db, decoded);
    if (rol !== "admin" && rol !== "visor") {
      return res.status(403).json({ error: "Solo un administrador o visor puede restablecer contraseñas" });
    }

    const target = await db.doc(`users/${uid}`).get();
    if (!target.exists) {
      return res.status(404).json({ error: "Usuario no encontrado" });
    }
    const data = target.data();
    if (data.rol === "admin" || data.rol === "visor") {
      return res.status(403).json({ error: "No se puede restablecer la contraseña de un administrador o visor" });
    }
    const usuario = (data.usuario || "").trim();
    if (!usuario) {
      return res.status(400).json({ error: "El usuario no tiene nombre de usuario definido" });
    }

    const nuevaPassword = `${usuario}${SUFIJO_PASSWORD}`;
    if (nuevaPassword.length < 6) {
      return res.status(400).json({ error: "La contraseña resultante es demasiado corta (mínimo 6 caracteres)" });
    }

    // El id del documento puede no coincidir con el uid de Auth (usuarios cargados al inicio),
    // así que se resuelve la cuenta de Auth por email cuando está disponible.
    const authUser = data.email ? await auth.getUserByEmail(data.email) : await auth.getUser(uid);
    await auth.updateUser(authUser.uid, { password: nuevaPassword });

    return res.status(200).json({ ok: true, usuario, password: nuevaPassword });
  } catch (err) {
    console.error("reset-password error:", err);
    if (err.code === "auth/user-not-found") {
      return res.status(404).json({ error: "El usuario no existe en Firebase Auth" });
    }
    return res.status(500).json({ error: "Error interno al restablecer la contraseña" });
  }
}
