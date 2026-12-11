import { initializeApp } from "https://www.gstatic.com/firebasejs/11.6.0/firebase-app.js";
import {
  getAuth,
  onAuthStateChanged,
  signInWithEmailAndPassword,
  signInWithPopup,
  GoogleAuthProvider,
  linkWithCredential,
  getAdditionalUserInfo,
  sendEmailVerification,
  signOut,
} from "https://www.gstatic.com/firebasejs/11.6.0/firebase-auth.js";
import {
  getFirestore,
  doc,
  getDoc,
  setDoc,
  addDoc,
  collection,
  getDocs,
  query,
  where,
  serverTimestamp,
} from "https://www.gstatic.com/firebasejs/11.6.0/firebase-firestore.js";
import { firebaseConfig, ADMIN_EMAIL, SITE_URL, configLista } from "./firebase-config.js";
import { descargarRegistroPdf, textoRegistro } from "./pdf-registro.js?v=6";

const MESES = ["gener", "febrer", "març", "abril", "maig", "juny", "juliol", "agost", "setembre", "octubre", "novembre", "desembre"];
const EMPRESAS = ["Comercial Sinfreu", "Novaris Europa"];

const mensajeEl = document.querySelector("#mensaje");
let auth;
let db;
let perfilActual = null;
let verificacionEnviada = false;
let personasPdf = [];
let ignorantSessio = false;
let conservarMissatge = false;
let credencialGoogle = null;
let correuEnllac = "";

function mostrar(nombre) {
  for (const vista of document.querySelectorAll("[data-vista]")) {
    vista.hidden = vista.dataset.vista !== nombre;
  }
}

function mensaje(texto, tipo) {
  mensajeEl.hidden = !texto;
  mensajeEl.textContent = texto || "";
  mensajeEl.className = tipo || "aviso";
}

function textoError(error) {
  const codigo = error && error.code;
  const textos = {
    "auth/invalid-email": "El correu no és vàlid.",
    "auth/invalid-credential": "El correu o la contrasenya no són correctes.",
    "auth/wrong-password": "El correu o la contrasenya no són correctes.",
    "auth/user-not-found": "El correu o la contrasenya no són correctes.",
    "auth/too-many-requests": "Massa intents. Espera una mica i torna-ho a provar.",
    "auth/operation-not-allowed": "A Firebase cal activar l'accés amb correu i contrasenya.",
    "permission-denied": "No tens permís. Si ets empleat, l'administrador ha d'autoritzar el teu correu a Firestore.",
    "auth/popup-closed-by-user": "S'ha tancat la finestra de Google.",
    "auth/popup-blocked": "El navegador ha bloquejat la finestra de Google.",
    "auth/unauthorized-domain": "Aquest domini no està autoritzat a Firebase.",
    "auth/account-exists-with-different-credential": "Aquest correu ja té contrasenya. Escriu-la per enllaçar Google.",
  };
  if (codigo && textos[codigo]) return textos[codigo];
  if (error && error.message && !codigo) return error.message;
  return "No s'ha pogut completar. Torna-ho a provar.";
}

function correoDe(valor) {
  return String(valor || "").trim().toLowerCase();
}

function esAdmin(user) {
  return correoDe(user.email) === ADMIN_EMAIL;
}

function nombreDe(user) {
  const visible = String(user.displayName || "").trim();
  if (visible) return visible;
  if (esAdmin(user)) return "Administrador";
  const correo = correoDe(user.email);
  return correo.split("@")[0] || correo;
}

function isoLocal(fecha) {
  const mes = String(fecha.getMonth() + 1).padStart(2, "0");
  const dia = String(fecha.getDate()).padStart(2, "0");
  return `${fecha.getFullYear()}-${mes}-${dia}`;
}

function haceCuatroAnos() {
  const fecha = new Date();
  fecha.setFullYear(fecha.getFullYear() - 4);
  return isoLocal(fecha);
}

function inicioPdf(fecha) {
  return `${fecha.getFullYear() - 4}-01-01`;
}

function fallo(texto) {
  throw new Error(texto);
}

function cargarJsPDF() {
  if (window.jspdf && window.jspdf.jsPDF) return Promise.resolve(window.jspdf.jsPDF);
  return new Promise((resolve, reject) => {
    const script = document.createElement("script");
    script.src = "vendor/jspdf-2.5.2.umd.min.js";
    script.onload = () => {
      if (window.jspdf && window.jspdf.jsPDF) resolve(window.jspdf.jsPDF);
      else reject(new Error("No s'ha pogut preparar el PDF."));
    };
    script.onerror = () => reject(new Error("No s'ha pogut carregar el PDF."));
    document.head.append(script);
  });
}

async function conBoton(boton, textoEspera, accion) {
  const texto = boton.textContent;
  boton.disabled = true;
  boton.textContent = textoEspera;
  try {
    await accion();
  } finally {
    boton.disabled = false;
    boton.textContent = texto;
  }
}

function empresaDe(valor) {
  return EMPRESAS.includes(valor) ? valor : "";
}

function textoConEmpresa(nombre, empresa) {
  return empresa ? `${nombre} · ${empresa}` : nombre;
}

function compararJornada(a, b) {
  return String(a.fecha || "").localeCompare(String(b.fecha || ""))
    || String(a.inicio || "").localeCompare(String(b.inicio || ""))
    || String(a.fin || "").localeCompare(String(b.fin || ""));
}

function pintarHorarios(contenedor, jornadas) {
  contenedor.replaceChildren();
  if (!jornadas.length) {
    const vacio = document.createElement("p");
    vacio.textContent = "Encara no hi ha jornades registrades.";
    contenedor.append(vacio);
    return;
  }

  const anos = new Map();
  for (const jornada of jornadas) {
    const [anio, mes] = jornada.fecha.split("-");
    if (!anos.has(anio)) anos.set(anio, new Map());
    const meses = anos.get(anio);
    if (!meses.has(mes)) meses.set(mes, []);
    meses.get(mes).push(jornada);
  }

  const hoy = new Date();
  const anioActual = String(hoy.getFullYear());
  const mesActual = String(hoy.getMonth() + 1).padStart(2, "0");

  const clavesAnio = [...anos.keys()].sort((a, b) => b.localeCompare(a));
  for (const anio of clavesAnio) {
    const meses = anos.get(anio);
    const detalleAnio = document.createElement("details");
    detalleAnio.open = anio === anioActual;
    const resumenAnio = document.createElement("summary");
    resumenAnio.textContent = anio;
    detalleAnio.append(resumenAnio);

    const clavesMes = [...meses.keys()].sort((a, b) => b.localeCompare(a));
    for (const mes of clavesMes) {
      const detalleMes = document.createElement("details");
      detalleMes.open = anio === anioActual && mes === mesActual;
      const resumenMes = document.createElement("summary");
      resumenMes.textContent = MESES[Number(mes) - 1] || mes;
      detalleMes.append(resumenMes);

      const dias = meses.get(mes).slice().sort((a, b) => compararJornada(b, a));
      for (const jornada of dias) {
        const linea = document.createElement("div");
        linea.className = "dia";
        const dia = document.createElement("span");
        dia.textContent = String(Number(jornada.fecha.slice(8)));
        const horas = document.createElement("span");
        horas.className = "horas";
        let texto = `${jornada.inicio}–${jornada.fin}`;
        if (jornada.pausaInicio && jornada.pausaFin) {
          texto += ` (pausa ${jornada.pausaInicio}–${jornada.pausaFin})`;
        }
        horas.append(document.createTextNode(texto));
        const anotado = textoRegistro(jornada.creadoEn);
        if (anotado) {
          const registro = document.createElement("span");
          registro.className = "registro";
          registro.textContent = `Anotat ${anotado}`;
          horas.append(registro);
        }
        linea.append(dia, horas);
        detalleMes.append(linea);
      }
      detalleAnio.append(detalleMes);
    }
    contenedor.append(detalleAnio);
  }
}

async function leerJornadas(campo, valor) {
  const desde = haceCuatroAnos();
  const consulta = query(collection(db, "jornadas"), where(campo, "==", valor));
  const snap = await getDocs(consulta);
  return snap.docs
    .map((item) => item.data())
    .filter((jornada) => jornada.fecha >= desde)
    .sort(compararJornada);
}

async function asegurarPerfil(user) {
  const ref = doc(db, "usuarios", user.uid);
  const snap = await getDoc(ref);
  if (snap.exists()) return snap.data();

  const datos = {
    nombre: nombreDe(user),
    correo: correoDe(user.email),
    rol: esAdmin(user) ? "admin" : "empleado",
  };
  if (!esAdmin(user)) {
    const alta = await getDoc(doc(db, "autorizados", datos.correo));
    const empresa = alta.exists() ? empresaDe(alta.data().empresa) : "";
    if (!empresa) fallo("Falta l'empresa. L'administrador l'ha d'escriure al document d'autorizados abans del primer accés.");
    datos.empresa = empresa;
  }
  await setDoc(ref, datos);
  return datos;
}

async function cargarPersonas() {
  const select = document.querySelector("#elige-persona");
  const elegido = select.value;
  const snap = await getDocs(collection(db, "usuarios"));
  const personas = snap.docs
    .map((item) => item.data())
    .filter((persona) => persona.rol === "empleado")
    .sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));

  select.replaceChildren();
  const vacio = document.createElement("option");
  vacio.value = "";
  vacio.textContent = personas.length ? "Tria una persona" : "Encara no ha entrat cap persona";
  select.append(vacio);

  for (const persona of personas) {
    const option = document.createElement("option");
    option.value = persona.correo;
    option.textContent = textoConEmpresa(persona.nombre, empresaDe(persona.empresa));
    option.dataset.empresa = empresaDe(persona.empresa);
    select.append(option);
  }
  if ([...select.options].some((option) => option.value === elegido)) select.value = elegido;
}

function nombreReciente(jornadas) {
  const ordenadas = jornadas.slice().sort(compararJornada);
  const ultima = ordenadas[ordenadas.length - 1];
  return (ultima && ultima.nombre) || "";
}

function empresaReciente(jornadas, ficha) {
  const ordenadas = jornadas.slice().sort(compararJornada);
  for (let i = ordenadas.length - 1; i >= 0; i -= 1) {
    const empresa = empresaDe(ordenadas[i].empresa);
    if (empresa) return empresa;
  }
  return empresaDe(ficha && ficha.empresa);
}

async function personasConHorario() {
  const ahora = new Date();
  const desde = inicioPdf(ahora);
  const hasta = isoLocal(ahora);
  const [snap, fichas] = await Promise.all([
    getDocs(collection(db, "jornadas")),
    getDocs(collection(db, "usuarios")),
  ]);
  const porFicha = new Map();
  for (const item of fichas.docs) {
    const datos = item.data();
    if (datos.correo) porFicha.set(correoDe(datos.correo), datos);
  }
  const porCorreo = new Map();
  for (const item of snap.docs) {
    const jornada = item.data();
    if (!jornada.fecha || jornada.fecha < desde || jornada.fecha > hasta) continue;
    const correo = correoDe(jornada.correo);
    if (!correo) continue;
    if (!porCorreo.has(correo)) porCorreo.set(correo, []);
    porCorreo.get(correo).push(jornada);
  }

  return [...porCorreo.entries()]
    .map(([correo, jornadas]) => ({
      correo,
      nombre: nombreReciente(jornadas) || correo,
      empresa: empresaReciente(jornadas, porFicha.get(correo)),
      jornadas: jornadas.slice().sort(compararJornada),
    }))
    .sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));
}

function actualizarBotonPdf() {
  const caja = document.querySelector("#elige-pdf");
  const marcadas = caja.querySelectorAll("input[value]:checked").length;
  const total = caja.querySelectorAll("input[value]").length;
  document.querySelector("#descargar-pdf").disabled = marcadas === 0;
  const todas = document.querySelector("#pdf-todas");
  if (todas) todas.checked = total > 0 && marcadas === total;
}

function pintarSeleccionPdf() {
  const caja = document.querySelector("#elige-pdf");
  const texto = document.querySelector("#texto-pdf");
  const boton = document.querySelector("#descargar-pdf");
  caja.replaceChildren();
  if (!personasPdf.length) {
    texto.textContent = "Encara no hi ha horaris per descarregar.";
    boton.disabled = true;
    return;
  }

  texto.textContent = "Tria qui vols incloure. Només hi surten les persones amb horaris dels últims 4 anys.";
  const todas = document.createElement("label");
  todas.className = "persona-pdf";
  const marcaTodas = document.createElement("input");
  marcaTodas.type = "checkbox";
  marcaTodas.id = "pdf-todas";
  const textoTodas = document.createElement("span");
  textoTodas.textContent = "Totes";
  todas.append(marcaTodas, textoTodas);
  caja.append(todas);
  marcaTodas.addEventListener("change", () => {
    for (const casilla of caja.querySelectorAll("input[value]")) casilla.checked = marcaTodas.checked;
    actualizarBotonPdf();
  });

  for (const persona of personasPdf) {
    const etiqueta = document.createElement("label");
    etiqueta.className = "persona-pdf";
    const casilla = document.createElement("input");
    casilla.type = "checkbox";
    casilla.value = persona.correo;
    casilla.addEventListener("change", actualizarBotonPdf);
    const nombre = document.createElement("span");
    nombre.textContent = textoConEmpresa(persona.nombre, persona.empresa);
    etiqueta.append(casilla, nombre);
    caja.append(etiqueta);
  }
  boton.disabled = true;
}

async function mostrarAdmin() {
  document.querySelector("#saludo-admin").textContent = "Hola. Des d'aquí consultes els horaris.";
  mostrar("admin");
  await cargarPersonas();
  personasPdf = await personasConHorario();
  pintarSeleccionPdf();
}

async function mostrarEmpleado() {
  const empresa = empresaDe(perfilActual.empresa);
  document.querySelector("#saludo-empleado").textContent = empresa
    ? `Hola, ${perfilActual.nombre}. ${empresa}.`
    : `Hola, ${perfilActual.nombre}.`;
  document.querySelector("#fecha").value = isoLocal(new Date());
  document.querySelector("#fecha").max = isoLocal(new Date());
  document.querySelector("#fecha").min = haceCuatroAnos();
  mostrar("empleado");
  const jornadas = await leerJornadas("uid", auth.currentUser.uid);
  pintarHorarios(document.querySelector("#horarios-empleado"), jornadas);
}

async function enviarVerificacion(user) {
  await sendEmailVerification(user, { url: SITE_URL, handleCodeInApp: false });
  verificacionEnviada = true;
}

async function mostrarVerificacion(user) {
  document.querySelector("#texto-verificar").textContent = `T'hem enviat un enllaç a ${correoDe(user.email)}. Obre'l i després prem el botó de sota. Si no el veus, mira el correu brossa.`;
  mostrar("verificar");
  if (!verificacionEnviada) {
    try {
      await enviarVerificacion(user);
    } catch (error) {
      mensaje(textoError(error), "error");
    }
  }
}

function mostrarEnllac(correu) {
  correuEnllac = correu;
  const formulari = document.querySelector("#form-enllac");
  formulari.hidden = false;
  document.querySelector("#text-enllac").textContent = `${correu} ja té contrasenya. Escriu-la una vegada per enllaçar Google. Després podràs entrar només amb Google.`;
  document.querySelector("#enllac-pass").value = "";
}

function amagarEnllac() {
  credencialGoogle = null;
  correuEnllac = "";
  document.querySelector("#form-enllac").hidden = true;
}

async function aplicarSessio(user) {
  if (!user) {
    perfilActual = null;
    mostrar("login");
    if (!conservarMissatge) mensaje("");
    conservarMissatge = false;
    return;
  }
  try {
    if (!esAdmin(user) && !user.emailVerified) {
      await mostrarVerificacion(user);
      return;
    }
    perfilActual = await asegurarPerfil(user);
    mensaje("");
    amagarEnllac();
    if (perfilActual.rol === "admin") await mostrarAdmin();
    else await mostrarEmpleado();
  } catch (error) {
    const text = textoError(error);
    conservarMissatge = true;
    await signOut(auth);
    mensaje(text, "error");
  }
}

async function entrarSiConfirmado(user) {
  await user.reload();
  await user.getIdToken(true);
  if (!user.emailVerified) {
    mensaje("El correu encara no està confirmat. Obre l'enllaç i torna-ho a provar.", "error");
    return;
  }
  mensaje("");
  perfilActual = await asegurarPerfil(user);
  await mostrarEmpleado();
}

document.querySelector("#form-entrar").addEventListener("submit", async (evento) => {
  evento.preventDefault();
  const formulario = evento.currentTarget;
  const datos = new FormData(formulario);
  const boton = formulario.querySelector("button");
  await conBoton(boton, "Entrant…", async () => {
    try {
      await signInWithEmailAndPassword(auth, correoDe(datos.get("correo")), String(datos.get("pass")));
      mensaje("");
      formulario.reset();
    } catch (error) {
      mensaje(textoError(error), "error");
    }
  });
});

document.querySelector("#entrar-google").addEventListener("click", async (evento) => {
  await conBoton(evento.currentTarget, "Obrint Google…", async () => {
    ignorantSessio = true;
    try {
      const proveidor = new GoogleAuthProvider();
      proveidor.setCustomParameters({ prompt: "select_account" });
      const resultat = await signInWithPopup(auth, proveidor);
      const info = getAdditionalUserInfo(resultat);
      if (info && info.isNewUser) {
        conservarMissatge = true;
        await resultat.user.delete();
        mensaje("Aquest correu no està donat d'alta. L'administrador l'ha de crear a la consola i a Firestore.", "error");
        mostrar("login");
        conservarMissatge = true;
        return;
      }
      ignorantSessio = false;
      await aplicarSessio(resultat.user);
    } catch (error) {
      if (error.code === "auth/account-exists-with-different-credential") {
        credencialGoogle = GoogleAuthProvider.credentialFromError(error);
        mostrarEnllac(correoDe(error.customData && error.customData.email));
        mensaje(textoError(error), "aviso");
        return;
      }
      mensaje(textoError(error), "error");
    } finally {
      ignorantSessio = false;
    }
  });
});

document.querySelector("#form-enllac").addEventListener("submit", async (evento) => {
  evento.preventDefault();
  const formulari = evento.currentTarget;
  const boton = formulari.querySelector("button");
  await conBoton(boton, "Enllaçant…", async () => {
    ignorantSessio = true;
    try {
      if (!credencialGoogle || !correuEnllac) return;
      const credencial = await signInWithEmailAndPassword(auth, correuEnllac, String(new FormData(formulari).get("pass")));
      await linkWithCredential(credencial.user, credencialGoogle);
      const usuari = credencial.user;
      amagarEnllac();
      formulari.reset();
      ignorantSessio = false;
      await aplicarSessio(usuari);
    } catch (error) {
      mensaje(textoError(error), "error");
    } finally {
      ignorantSessio = false;
    }
  });
});

document.querySelector("#ya-confirme").addEventListener("click", async (evento) => {
  await conBoton(evento.currentTarget, "Comprovant…", async () => {
    try {
      await entrarSiConfirmado(auth.currentUser);
    } catch (error) {
      mensaje(textoError(error), "error");
    }
  });
});

document.querySelector("#reenviar").addEventListener("click", async (evento) => {
  await conBoton(evento.currentTarget, "Enviant…", async () => {
    try {
      await enviarVerificacion(auth.currentUser);
      mensaje("Hem tornat a enviar l'enllaç. Mira també el correu brossa.", "ok");
    } catch (error) {
      mensaje(textoError(error), "error");
    }
  });
});

document.querySelector("#elige-persona").addEventListener("change", async (evento) => {
  const correo = evento.currentTarget.value;
  const contenedor = document.querySelector("#horarios-admin");
  contenedor.replaceChildren();
  if (!correo) return;
  try {
    const jornadas = await leerJornadas("correo", correo);
    pintarHorarios(contenedor, jornadas);
    const empresa = empresaDe(evento.currentTarget.selectedOptions[0].dataset.empresa);
    if (empresa) {
      const linea = document.createElement("p");
      linea.className = "sub";
      linea.textContent = empresa;
      contenedor.prepend(linea);
    }
  } catch (error) {
    mensaje(textoError(error), "error");
  }
});

document.querySelector("#form-jornada").addEventListener("submit", async (evento) => {
  evento.preventDefault();
  const formulario = evento.currentTarget;
  const datos = new FormData(formulario);
  const boton = formulario.querySelector("button[type=submit]");
  await conBoton(boton, "Registrant…", async () => {
    try {
      const fecha = String(datos.get("fecha"));
      const inicio = String(datos.get("inicio"));
      const fin = String(datos.get("fin"));
      const hoy = isoLocal(new Date());
      if (fecha > hoy) fallo("La data no pot ser posterior a avui.");
      if (fecha < haceCuatroAnos()) fallo("Només es poden registrar jornades dels últims 4 anys.");
      if (fin <= inicio) fallo("L'hora de finalització ha de ser posterior a la d'inici.");

      const jornada = {
        uid: auth.currentUser.uid,
        correo: correoDe(auth.currentUser.email),
        nombre: perfilActual.nombre,
        fecha,
        inicio,
        fin,
        creadoEn: serverTimestamp(),
      };
      const empresa = empresaDe(perfilActual.empresa);
      if (empresa) jornada.empresa = empresa;

      const pausaAbierta = document.querySelector("#pausa").open;
      if (pausaAbierta) {
        const pausaInicio = String(datos.get("pausaInicio") || "");
        const pausaFin = String(datos.get("pausaFin") || "");
        if (!pausaInicio || !pausaFin) fallo("Escriu l'inici i el final de la pausa, o tanca-la si no la vols anotar.");
        if (pausaFin <= pausaInicio) fallo("El final de la pausa ha de ser posterior a l'inici.");
        if (pausaInicio < inicio || pausaFin > fin) fallo("La pausa ha de quedar dins de la jornada.");
        jornada.pausaInicio = pausaInicio;
        jornada.pausaFin = pausaFin;
      }

      await addDoc(collection(db, "jornadas"), jornada);
      document.querySelector("#inicio").value = "";
      document.querySelector("#fin").value = "";
      document.querySelector("#pausa-inicio").value = "";
      document.querySelector("#pausa-fin").value = "";
      document.querySelector("#pausa").open = false;
      const jornadas = await leerJornadas("uid", auth.currentUser.uid);
      pintarHorarios(document.querySelector("#horarios-empleado"), jornadas);
      mensaje("S'ha registrat la jornada.", "ok");
    } catch (error) {
      mensaje(textoError(error), "error");
    }
  });
});

async function salir() {
  verificacionEnviada = false;
  perfilActual = null;
  await signOut(auth);
  mensaje("");
  mostrar("login");
}

document.querySelector("#descargar-pdf").addEventListener("click", async (evento) => {
  await conBoton(evento.currentTarget, "Descarregant…", async () => {
    try {
      const elegidos = new Set(
        [...document.querySelectorAll("#elige-pdf input[value]:checked")].map((casilla) => casilla.value),
      );
      const personas = personasPdf.filter((persona) => elegidos.has(persona.correo));
      if (!personas.length) return;
      const generado = new Date();
      const jsPDF = await cargarJsPDF();
      let logo = "";
      if (personas.some((persona) => persona.empresa === "Novaris Europa")) {
        const respuesta = await fetch("logo-novaris.png");
        if (!respuesta.ok) fallo("No s'ha pogut carregar el logotip.");
        const bytes = new Uint8Array(await respuesta.arrayBuffer());
        let binario = "";
        for (const byte of bytes) binario += String.fromCharCode(byte);
        logo = `data:image/png;base64,${btoa(binario)}`;
      }
      descargarRegistroPdf(jsPDF, personas, {
        desde: inicioPdf(generado),
        hasta: isoLocal(generado),
        generado,
        logo,
      });
      mensaje("PDF descarregat.", "ok");
    } catch (error) {
      mensaje(textoError(error), "error");
    }
  });
});

document.querySelector("#salir-admin").addEventListener("click", salir);
document.querySelector("#salir-empleado").addEventListener("click", salir);
document.querySelector("#salir-verificar").addEventListener("click", salir);

async function arrancar() {
  mostrar("login");
  if (!configLista()) {
    mensaje("Falta omplir firebase-config.js amb les dades del projecte de Firebase.", "aviso");
    for (const boton of document.querySelectorAll("button")) boton.disabled = true;
    return;
  }

  const app = initializeApp(firebaseConfig);
  auth = getAuth(app);
  auth.languageCode = "ca";
  db = getFirestore(app);

  onAuthStateChanged(auth, async (user) => {
    if (ignorantSessio) return;
    await aplicarSessio(user);
  });
}

arrancar();
