// Rellena estos datos en Firebase: configuración del proyecto, en el SDK web.
// Consola: https://console.firebase.google.com
// 1. Crea el proyecto (plan Spark).
// 2. Authentication: activa Correo/contraseña y Enlace del correo.
// 3. Crea Firestore y publica firestore.rules.
// 4. En Authentication > Settings > Authorized domains, añade comercialsinfreu.github.io.
// 5. Índices de firestore.indexes.json (uid+fecha y correo+fecha en jornadas).
// No pongas aquí claves de cuenta de servicio: esta configuración es la del navegador.

export const firebaseConfig = {
  apiKey: "AIzaSyAlVjh2YWt-96VXbD1nMtF4566kCrxiztE",
  authDomain: "control-horari-2cb65.firebaseapp.com",
  projectId: "control-horari-2cb65",
  storageBucket: "control-horari-2cb65.firebasestorage.app",
  messagingSenderId: "535820150190",
  appId: "1:535820150190:web:20c927c6c9d53e183b543f",
};

export const ADMIN_EMAIL = "comercialsinfreu@gmail.com";

export const SITE_URL = "https://comercialsinfreu.github.io/ControlHorariPublic/";

export function configLista() {
  return Boolean(firebaseConfig.apiKey && firebaseConfig.projectId && firebaseConfig.authDomain && firebaseConfig.appId);
}
