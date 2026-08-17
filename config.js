// ============================================================
// CONFIGURACIÓN — completar con tus propios datos
// ============================================================
// No compartas este archivo con las claves ya cargadas en
// repositorios públicos si te preocupa la privacidad del correo
// de administración. Para un repo privado no hay problema.

const CONFIG = {
  // 1) Google Cloud Console > Credenciales > ID de cliente OAuth 2.0
  //    Tipo: Aplicación web
  //    Orígenes autorizados: la URL donde vas a alojar la app
  //    (ej: https://tuusuario.github.io)
  GOOGLE_CLIENT_ID: "PEGAR_TU_CLIENT_ID_AQUI.apps.googleusercontent.com",

  // 2) EmailJS (emailjs.com) — plan gratis alcanza
  EMAILJS_PUBLIC_KEY: "PEGAR_TU_PUBLIC_KEY_AQUI",
  EMAILJS_SERVICE_ID: "PEGAR_TU_SERVICE_ID_AQUI",
  EMAILJS_TEMPLATE_ID: "PEGAR_TU_TEMPLATE_ID_AQUI",

  // 3) Mail fijo de administración que recibe las rendiciones
  ADMIN_EMAIL: "administracion@tuempresa.com",

  // 4) Nombre que aparece en la app (opcional)
  APP_TITLE: "Boletas — Registro de cobranzas",
};
