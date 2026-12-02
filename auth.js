const API_AUTH = 'https://appgestiongastos.onrender.com//api/auth';
const TOKEN_KEY = 'gastos_jwt_token';
const USER_KEY = 'gastos_auth_username';

const loginForm = document.getElementById('loginForm');
const registerForm = document.getElementById('registerForm');
const loginMessage = document.getElementById('loginMessage');
const registerMessage = document.getElementById('registerMessage');
const btnLogin = document.getElementById('btnLogin');
const btnRegister = document.getElementById('btnRegister');

function mostrarMensaje(elemento, texto, tipo) {
  elemento.textContent = texto;
  elemento.className = `auth-alert ${
    tipo === 'success' ? 'auth-alert-success' : 'auth-alert-error'
  }`;
}

function limpiarMensaje(elemento) {
  elemento.textContent = '';
  elemento.className = 'auth-alert oculto';
}

function extraerMensajeError(json, mensajePorDefecto) {
  if (json && json.error) {
    const err = json.error;
    if (Array.isArray(err.detalles) && err.detalles.length > 0) {
      const detalleTexto = err.detalles
        .map((d) => `${d.campo}: ${d.mensaje}`)
        .join(' | ');
      return `${err.mensaje || 'Datos inválidos'} (${detalleTexto})`;
    }
    if (err.mensaje) return err.mensaje;
  }
  if (json && json.message) return json.message;
  return mensajePorDefecto;
}

loginForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  limpiarMensaje(loginMessage);

  const username = document.getElementById('loginUsername').value.trim();
  const password = document.getElementById('loginPassword').value;

  if (!username || !password) {
    mostrarMensaje(
      loginMessage,
      'Por favor, completa usuario y contraseña.',
      'error',
    );
    return;
  }

  btnLogin.disabled = true;
  try {
    const res = await fetch(`${API_AUTH}/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password }),
    });

    const json = await res.json().catch(() => null);

    if (!res.ok) {
      mostrarMensaje(
        loginMessage,
        extraerMensajeError(json, 'Usuario o contraseña incorrectos.'),
        'error',
      );
      return;
    }

    const token = json?.data?.token;
    if (!token) {
      mostrarMensaje(
        loginMessage,
        'No se recibió el token de autenticación.',
        'error',
      );
      return;
    }

    localStorage.setItem(TOKEN_KEY, token);
    localStorage.setItem(USER_KEY, username);

    mostrarMensaje(
      loginMessage,
      'Inicio de sesión exitoso. Redirigiendo...',
      'success',
    );
    setTimeout(() => {
      window.location.href = 'gastos.html';
    }, 400);
  } catch (error) {
    console.error('Error en login:', error);
    mostrarMensaje(
      loginMessage,
      'No se pudo conectar con el servidor (https://appgestiongastos.onrender.com/). Verifica que el backend esté en ejecución y CORS funcione correctamente.',
      'error',
    );
  } finally {
    btnLogin.disabled = false;
  }
});

registerForm.addEventListener('submit', async (e) => {
  e.preventDefault();
  limpiarMensaje(registerMessage);

  const username = document.getElementById('registerUsername').value.trim();
  const password = document.getElementById('registerPassword').value;

  if (!username || !password) {
    mostrarMensaje(
      registerMessage,
      'Por favor, completa el nuevo usuario y la contraseña.',
      'error',
    );
    return;
  }

  btnRegister.disabled = true;
  try {
    const res = await fetch(`${API_AUTH}/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username, password }),
    });

    const json = await res.json().catch(() => null);

    if (!res.ok) {
      mostrarMensaje(
        registerMessage,
        extraerMensajeError(json, 'No se pudo registrar el usuario.'),
        'error',
      );
      return;
    }

    const token = json?.data?.token;
    if (token) {
      localStorage.setItem(TOKEN_KEY, token);
      localStorage.setItem(USER_KEY, username);
    }

    mostrarMensaje(
      registerMessage,
      'Usuario registrado correctamente. Ingresando al sistema...',
      'success',
    );
    registerForm.reset();

    if (token) {
      setTimeout(() => {
        window.location.href = 'gastos.html';
      }, 600);
    }
  } catch (error) {
    console.error('Error en registro:', error);
    mostrarMensaje(
      registerMessage,
      'Error de conexión con el servidor',
      'error',
    );
  } finally {
    btnRegister.disabled = false;
  }
});
