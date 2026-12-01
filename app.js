import { initializeApp } from "https://www.gstatic.com/firebasejs/11.6.0/firebase-app.js";
import {
  getAuth,
  onAuthStateChanged,
  sendSignInLinkToEmail,
  isSignInWithEmailLink,
  signInWithEmailLink,
  createUserWithEmailAndPassword,
  signInWithEmailAndPassword,
  deleteUser,
  signOut,
  updatePassword,
} from "https://www.gstatic.com/firebasejs/11.6.0/firebase-auth.js";
import {
  getFirestore,
  doc,
  getDoc,
  setDoc,
  updateDoc,
  addDoc,
  collection,
  getDocs,
  query,
  where,
  orderBy,
  serverTimestamp,
} from "https://www.gstatic.com/firebasejs/11.6.0/firebase-firestore.js";
import { firebaseConfig, ADMIN_EMAIL, SITE_URL, configLista } from "./firebase-config.js";

const MESES = ["enero", "febrero", "marzo", "abril", "mayo", "junio", "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre"];

const mensajeEl = document.querySelector("#mensaje");
let auth;
let db;
let perfilActual = null;
let listo = false;
let creandoCuenta = false;
let esperandoCorreoEnlace = false;
let enlacePendiente = "";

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
    "auth/invalid-email": "El correo no es válido.",
    "auth/email-already-in-use": "Ya tienes contraseña. Entra con ella.",
    "auth/invalid-credential": "El correo o la contraseña no son correctos.",
    "auth/wrong-password": "El correo o la contraseña no son correctos.",
    "auth/user-not-found": "El correo o la contraseña no son correctos.",
    "auth/weak-password": "La contraseña debe tener al menos 6 caracteres.",
    "auth/too-many-requests": "Demasiados intentos. Espera un poco y vuelve a probar.",
    "auth/operation-not-allowed": "En Firebase hay que activar el acceso por correo y el enlace de correo.",
    "auth/invalid-action-code": "Este enlace ya no vale. Pide otro.",
    "auth/expired-action-code": "Este enlace ha caducado. Pide otro.",
    "auth/unauthorized-continue-uri": "En Firebase hay que autorizar el dominio comercialsinfreu.github.io.",
    "auth/invalid-continue-uri": "La dirección de vuelta del enlace no es válida.",
    "permission-denied": "No tienes permiso para hacer esto.",
  };
  if (codigo && textos[codigo]) return textos[codigo];
  if (error && error.message && !codigo) return error.message;
  if (error && typeof error.message === "string" && error.message.includes("index")) {
    return "Falta un índice en Firestore. Créalo con firestore.indexes.json desde la consola de Firebase.";
  }
  return "No se ha podido completar. Inténtalo de nuevo.";
}

function correoDe(valor) {
  return String(valor || "").trim().toLowerCase();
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

function fallo(texto) {
  const error = new Error(texto);
  throw error;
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

function pintarHorarios(contenedor, jornadas) {
  contenedor.replaceChildren();
  if (!jornadas.length) {
    const vacio = document.createElement("p");
    vacio.textContent = "Todavía no hay jornadas registradas.";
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

  for (const [anio, meses] of anos) {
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

      const dias = meses.get(mes).slice().sort((a, b) => b.fecha.localeCompare(a.fecha) || b.inicio.localeCompare(a.inicio));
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
        horas.textContent = texto;
        linea.append(dia, horas);
        detalleMes.append(linea);
      }
      detalleAnio.append(detalleMes);
    }
    contenedor.append(detalleAnio);
  }
}

async function leerJornadas(campo, valor) {
  const consulta = query(
    collection(db, "jornadas"),
    where(campo, "==", valor),
    where("fecha", ">=", haceCuatroAnos()),
    orderBy("fecha", "desc"),
  );
  const snap = await getDocs(consulta);
  return snap.docs.map((item) => item.data());
}

async function asegurarPerfil(user) {
  const ref = doc(db, "usuarios", user.uid);
  const snap = await getDoc(ref);
  if (snap.exists()) {
    const datos = snap.data();
    if (datos.rol === "empleado") {
      const inv = await getDoc(doc(db, "invitaciones", correoDe(user.email)));
      if (inv.exists() && inv.data().estado === "pendiente") {
        await updateDoc(inv.ref, { estado: "activo" });
      }
    }
    return datos;
  }

  if (correoDe(user.email) === ADMIN_EMAIL) {
    const datos = { nombre: "Administrador", correo: ADMIN_EMAIL, rol: "admin" };
    await setDoc(ref, datos);
    return datos;
  }

  const inv = await getDoc(doc(db, "invitaciones", correoDe(user.email)));
  if (inv.exists() && inv.data().estado === "pendiente") {
    return { pendiente: true, nombre: inv.data().nombre, correo: correoDe(user.email) };
  }

  await signOut(auth);
  mensaje("Este correo no está dado de alta. Pide al administrador que lo registre.", "error");
  return null;
}

async function cargarPersonas() {
  const select = document.querySelector("#elige-persona");
  const elegido = select.value;
  const snap = await getDocs(collection(db, "invitaciones"));
  const personas = snap.docs
    .map((item) => item.data())
    .sort((a, b) => a.nombre.localeCompare(b.nombre, "es"));

  select.replaceChildren();
  const vacio = document.createElement("option");
  vacio.value = "";
  vacio.textContent = personas.length ? "Elige a una persona" : "Todavía no hay personas dadas de alta";
  select.append(vacio);

  for (const persona of personas) {
    const option = document.createElement("option");
    option.value = persona.correo;
    option.textContent = persona.estado === "pendiente"
      ? `${persona.nombre} (aún sin contraseña)`
      : persona.nombre;
    select.append(option);
  }
  if ([...select.options].some((option) => option.value === elegido)) select.value = elegido;
}

async function mostrarAdmin() {
  document.querySelector("#saludo-admin").textContent = "Hola. Desde aquí das de alta a las personas y consultas sus horarios.";
  mostrar("admin");
  await cargarPersonas();
}

async function mostrarEmpleado() {
  document.querySelector("#saludo-empleado").textContent = `Hola, ${perfilActual.nombre}.`;
  document.querySelector("#fecha").value = isoLocal(new Date());
  document.querySelector("#fecha").max = isoLocal(new Date());
  document.querySelector("#fecha").min = haceCuatroAnos();
  mostrar("empleado");
  const jornadas = await leerJornadas("uid", auth.currentUser.uid);
  pintarHorarios(document.querySelector("#horarios-empleado"), jornadas);
}

document.querySelector("#ir-admin").addEventListener("click", () => {
  mensaje("");
  mostrar("admin-enlace");
});

document.querySelector("#ir-empleado").addEventListener("click", () => {
  mensaje("");
  mostrar("empleado-opcion");
});

document.querySelector("#ir-entrar").addEventListener("click", () => {
  mensaje("");
  mostrar("empleado-entrar");
});

document.querySelector("#ir-primera").addEventListener("click", () => {
  mensaje("");
  mostrar("empleado-primera");
});

for (const boton of document.querySelectorAll("[data-volver]")) {
  boton.addEventListener("click", () => {
    mensaje("");
    mostrar("entrada");
  });
}

document.querySelector("#volver-opcion").addEventListener("click", () => {
  mensaje("");
  mostrar("empleado-opcion");
});

document.querySelector("#volver-opcion-2").addEventListener("click", () => {
  mensaje("");
  mostrar("empleado-opcion");
});

document.querySelector("#enviar-enlace").addEventListener("click", async (evento) => {
  await conBoton(evento.currentTarget, "Enviando…", async () => {
    try {
      await sendSignInLinkToEmail(auth, ADMIN_EMAIL, {
        url: SITE_URL,
        handleCodeInApp: true,
      });
      window.localStorage.setItem("emailParaEnlace", ADMIN_EMAIL);
      mensaje("Revisa el correo comercialsinfreu@gmail.com y pulsa el enlace. Ábrelo en este mismo navegador.", "ok");
    } catch (error) {
      mensaje(textoError(error), "error");
    }
  });
});

document.querySelector("#form-entrar").addEventListener("submit", async (evento) => {
  evento.preventDefault();
  const datos = new FormData(evento.currentTarget);
  const boton = evento.currentTarget.querySelector("button");
  await conBoton(boton, "Entrando…", async () => {
    try {
      const correo = correoDe(datos.get("correo"));
      if (correo === ADMIN_EMAIL) fallo("El administrador entra con el enlace que se envía a su correo.");
      await signInWithEmailAndPassword(auth, correo, String(datos.get("pass")));
      mensaje("");
    } catch (error) {
      mensaje(textoError(error), "error");
    }
  });
});

document.querySelector("#form-primera").addEventListener("submit", async (evento) => {
  evento.preventDefault();
  const formulario = evento.currentTarget;
  const datos = new FormData(formulario);
  const boton = formulario.querySelector("button");
  await conBoton(boton, "Creando…", async () => {
    const correo = correoDe(datos.get("correo"));
    const pass = String(datos.get("pass"));
    const pass2 = String(datos.get("pass2"));
    let cred = null;
    let cuentaLista = false;
    creandoCuenta = true;
    try {
      if (correo === ADMIN_EMAIL) fallo("El administrador entra con el enlace que se envía a su correo.");
      if (pass.length < 6) fallo("La contraseña debe tener al menos 6 caracteres.");
      if (pass !== pass2) fallo("Las dos contraseñas no coinciden.");
      cred = await createUserWithEmailAndPassword(auth, correo, pass);
      const invRef = doc(db, "invitaciones", correo);
      const inv = await getDoc(invRef);
      if (!inv.exists()) {
        await deleteUser(cred.user);
        await signOut(auth);
        fallo("Este correo no está dado de alta. Pide al administrador que lo registre.");
      }
      if (inv.data().estado === "activo") {
        await deleteUser(cred.user);
        await signOut(auth);
        fallo("Ya tienes contraseña. Entra con ella.");
      }
      await setDoc(doc(db, "usuarios", cred.user.uid), {
        nombre: inv.data().nombre,
        correo,
        rol: "empleado",
      });
      await updateDoc(invRef, { estado: "activo" });
      cuentaLista = true;
      formulario.reset();
    } catch (error) {
      if (cred && !cuentaLista && auth.currentUser) {
        try { await deleteUser(cred.user); } catch { /* la cuenta ya no está */ }
        try { await signOut(auth); } catch { /* sesión ya cerrada */ }
      }
      mensaje(textoError(error), "error");
    } finally {
      creandoCuenta = false;
    }
    if (cuentaLista && auth.currentUser) {
      try {
        perfilActual = await asegurarPerfil(auth.currentUser);
        if (perfilActual) {
          mensaje("");
          await mostrarEmpleado();
        }
      } catch (error) {
        mensaje(textoError(error), "error");
      }
    }
  });
});

document.querySelector("#form-alta").addEventListener("submit", async (evento) => {
  evento.preventDefault();
  const formulario = evento.currentTarget;
  const datos = new FormData(formulario);
  const boton = formulario.querySelector("button");
  await conBoton(boton, "Guardando…", async () => {
    try {
      const correo = correoDe(datos.get("correo"));
      const nombre = String(datos.get("nombre") || "").trim();
      if (!nombre) fallo("Escribe el nombre.");
      if (!correo.includes("@")) fallo("El correo no es válido.");
      if (correo === ADMIN_EMAIL) fallo("Ese correo es el del administrador, no el de un empleado.");
      const ref = doc(db, "invitaciones", correo);
      const ya = await getDoc(ref);
      if (!ya.exists()) await setDoc(ref, { nombre, correo, estado: "pendiente" });
      await sendSignInLinkToEmail(auth, correo, {
        url: SITE_URL,
        handleCodeInApp: true,
      });
      formulario.reset();
      await cargarPersonas();
      const texto = ya.exists()
        ? `Hemos vuelto a enviar el correo a ${correo}. Si no lo ve, que mire el spam.`
        : `Hemos enviado un correo a ${correo}. Tiene que abrirlo y elegir una contraseña. Si no lo ve, que mire el spam.`;
      mensaje(texto, "ok");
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
  } catch (error) {
    mensaje(textoError(error), "error");
  }
});

document.querySelector("#form-jornada").addEventListener("submit", async (evento) => {
  evento.preventDefault();
  const datos = new FormData(evento.currentTarget);
  const boton = evento.currentTarget.querySelector("button[type=submit]");
  await conBoton(boton, "Registrando…", async () => {
    try {
      const fecha = String(datos.get("fecha"));
      const inicio = String(datos.get("inicio"));
      const fin = String(datos.get("fin"));
      const hoy = isoLocal(new Date());
      if (fecha > hoy) fallo("La fecha no puede ser posterior a hoy.");
      if (fecha < haceCuatroAnos()) fallo("Solo se pueden registrar jornadas de los últimos 4 años.");
      if (fin <= inicio) fallo("La hora de fin tiene que ser posterior a la de inicio.");

      const jornada = {
        uid: auth.currentUser.uid,
        correo: correoDe(auth.currentUser.email),
        nombre: perfilActual.nombre,
        fecha,
        inicio,
        fin,
        creadoEn: serverTimestamp(),
      };

      const pausaAbierta = document.querySelector("#pausa").open;
      if (pausaAbierta) {
        const pausaInicio = String(datos.get("pausaInicio") || "");
        const pausaFin = String(datos.get("pausaFin") || "");
        if (!pausaInicio || !pausaFin) fallo("Escribe el inicio y el fin de la pausa, o ciérrala si no quieres anotarla.");
        if (pausaFin <= pausaInicio) fallo("El fin de la pausa tiene que ser posterior al inicio.");
        if (pausaInicio < inicio || pausaFin > fin) fallo("La pausa tiene que estar dentro de la jornada.");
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
      mensaje("Jornada registrada.", "ok");
    } catch (error) {
      mensaje(textoError(error), "error");
    }
  });
});

async function salir() {
  await signOut(auth);
  perfilActual = null;
  mensaje("");
  mostrar("entrada");
}

document.querySelector("#salir-admin").addEventListener("click", salir);
document.querySelector("#salir-empleado").addEventListener("click", salir);

document.querySelector("#form-confirmar").addEventListener("submit", async (evento) => {
  evento.preventDefault();
  const boton = evento.currentTarget.querySelector("button");
  const correo = correoDe(new FormData(evento.currentTarget).get("correo"));
  await conBoton(boton, "Comprobando…", async () => {
    try {
      if (!correo.includes("@")) fallo("El correo no es válido.");
      await signInWithEmailLink(auth, correo, enlacePendiente || window.location.href);
      esperandoCorreoEnlace = false;
      enlacePendiente = "";
      window.localStorage.removeItem("emailParaEnlace");
      window.history.replaceState({}, document.title, window.location.origin + window.location.pathname);
      mensaje("");
    } catch (error) {
      mensaje(textoError(error), "error");
    }
  });
});

document.querySelector("#form-clave").addEventListener("submit", async (evento) => {
  evento.preventDefault();
  const formulario = evento.currentTarget;
  const boton = formulario.querySelector("button");
  const datos = new FormData(formulario);
  await conBoton(boton, "Guardando…", async () => {
    try {
      const pass = String(datos.get("pass"));
      const pass2 = String(datos.get("pass2"));
      if (pass.length < 6) fallo("La contraseña debe tener al menos 6 caracteres.");
      if (pass !== pass2) fallo("Las dos contraseñas no coinciden.");
      const user = auth.currentUser;
      const correo = correoDe(user.email);
      const invRef = doc(db, "invitaciones", correo);
      const inv = await getDoc(invRef);
      if (!inv.exists()) fallo("Este correo no está dado de alta. Pide al administrador que lo registre.");
      await updatePassword(user, pass);
      await setDoc(doc(db, "usuarios", user.uid), {
        nombre: inv.data().nombre,
        correo,
        rol: "empleado",
      });
      if (inv.data().estado === "pendiente") await updateDoc(invRef, { estado: "activo" });
      perfilActual = { nombre: inv.data().nombre, correo, rol: "empleado" };
      formulario.reset();
      mensaje("");
      await mostrarEmpleado();
    } catch (error) {
      mensaje(textoError(error), "error");
    }
  });
});

async function arrancar() {
  mostrar("entrada");
  if (!configLista()) {
    mensaje("Falta rellenar firebase-config.js con los datos del proyecto de Firebase.", "aviso");
    for (const boton of document.querySelectorAll("button")) boton.disabled = true;
    return;
  }

  const app = initializeApp(firebaseConfig);
  auth = getAuth(app);
  auth.languageCode = "ca";
  db = getFirestore(app);

  if (isSignInWithEmailLink(auth, window.location.href)) {
    esperandoCorreoEnlace = true;
    enlacePendiente = window.location.href;
  }

  onAuthStateChanged(auth, async (user) => {
    if (creandoCuenta) return;
    if (!user) {
      perfilActual = null;
      listo = true;
      if (esperandoCorreoEnlace) {
        mostrar("confirmar-correo");
        return;
      }
      mostrar("entrada");
      return;
    }
    try {
      const perfil = await asegurarPerfil(user);
      listo = true;
      if (!perfil) return;
      if (perfil.pendiente) {
        document.querySelector("#clave-texto").textContent = `Hola, ${perfil.nombre}. Elige la contraseña con la que entrarás a partir de ahora.`;
        mostrar("elegir-clave");
        return;
      }
      if (correoDe(user.email) === ADMIN_EMAIL && perfil.rol !== "admin") {
        await signOut(auth);
        mensaje("Esta cuenta no puede usarse como administrador.", "error");
        return;
      }
      perfilActual = perfil;
      if (perfil.rol === "admin") await mostrarAdmin();
      else await mostrarEmpleado();
    } catch (error) {
      listo = true;
      mensaje(textoError(error), "error");
    }
  });

  if (esperandoCorreoEnlace && window.localStorage.getItem("emailParaEnlace")) {
    try {
      await signInWithEmailLink(auth, window.localStorage.getItem("emailParaEnlace"), enlacePendiente);
      esperandoCorreoEnlace = false;
      enlacePendiente = "";
      window.localStorage.removeItem("emailParaEnlace");
      window.history.replaceState({}, document.title, window.location.origin + window.location.pathname);
    } catch (error) {
      mensaje(textoError(error), "error");
      mostrar("confirmar-correo");
    }
  } else if (esperandoCorreoEnlace) {
    mostrar("confirmar-correo");
    mensaje("Escribe el correo donde has recibido el enlace.", "aviso");
  }
}

arrancar();
