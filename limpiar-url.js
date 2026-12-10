var params = new URLSearchParams(location.search);
if (params.has("correo") || params.has("pass")) {
  params.delete("correo");
  params.delete("pass");
  var resto = params.toString();
  history.replaceState(null, "", location.pathname + (resto ? "?" + resto : "") + location.hash);
}
