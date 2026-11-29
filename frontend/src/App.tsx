import { useEffect, useRef } from "react";
import { useAuth } from "./auth/AuthContext";
import { Switch } from "./components/Switch";
import { Window } from "./components/Window";
import { AccountPage } from "./pages/AccountPage";
import { GamePage } from "./pages/GamePage";
import { HomePage } from "./pages/HomePage";
import { LoginPage } from "./pages/LoginPage";
import { LogPage } from "./pages/LogPage";
import { MyGameDetailPage } from "./pages/MyGameDetailPage";
import { MyGamesPage } from "./pages/MyGamesPage";
import { RegisterPage } from "./pages/RegisterPage";
import { SearchPage } from "./pages/SearchPage";
import { useRoute } from "./router/useRoute";
import { useTheme } from "./theme/useTheme";

const NOT_FOUND_TITLE = "Página no encontrada";
const TITLES: Record<string, string> = {
  "/": "Bienvenido",
  "/registro": "Crear cuenta",
  "/entrar": "Iniciar sesión",
  "/cuenta": "Mi cuenta",
  "/juegos": "Buscar juegos",
  "/mi-registro": "Mi registro",
  "/historial": "Mi historial",
};

const MAX_ID = 2_147_483_647;

/** Id numérico de una ruta como "/juegos/12"; null si no es de ese tipo o el id no es válido. */
function idIn(path: string, prefix: string): number | null {
  const match = new RegExp(`^${prefix}/(\\d+)$`).exec(path);
  if (!match) return null;
  const id = Number(match[1]);
  return id >= 1 && id <= MAX_ID ? id : null;
}

function titleFor(path: string): string {
  if (TITLES[path]) return TITLES[path];
  if (idIn(path, "/juegos") !== null) return "Ficha del juego";
  if (idIn(path, "/mi-registro") !== null) return "Mi juego";
  return NOT_FOUND_TITLE;
}

export function App() {
  const [path, navigate] = useRoute();
  const { token, signOut } = useAuth();
  const [theme, toggleTheme] = useTheme();

  function logOut() {
    signOut();
    navigate("/entrar");
  }

  const gameId = idIn(path, "/juegos");
  const myGameId = idIn(path, "/mi-registro");

  let page;
  switch (gameId !== null ? "/juegos/:id" : myGameId !== null ? "/mi-registro/:id" : path) {
    case "/":
      page = <HomePage />;
      break;
    case "/registro":
      page = <RegisterPage navigate={navigate} />;
      break;
    case "/entrar":
      page = <LoginPage navigate={navigate} />;
      break;
    case "/cuenta":
      page = <AccountPage navigate={navigate} />;
      break;
    case "/juegos":
      page = <SearchPage />;
      break;
    case "/juegos/:id":
      page = <GamePage key={gameId} id={gameId!} navigate={navigate} />;
      break;
    case "/mi-registro":
      page = <MyGamesPage navigate={navigate} />;
      break;
    case "/mi-registro/:id":
      page = <MyGameDetailPage key={myGameId} id={myGameId!} navigate={navigate} />;
      break;
    case "/historial":
      page = <LogPage navigate={navigate} />;
      break;
    default:
      page = (
        <Window title="Página no encontrada" titleId="notfound-title" level={1}>
          <p>
            <a href="#/">Volver al inicio</a>
          </p>
        </Window>
      );
  }

  // Al cambiar de pantalla: título de la pestaña y foco en el encabezado (no al cargar).
  const firstRender = useRef(true);
  useEffect(() => {
    document.title = `${titleFor(path)} · RetroGameLog`;
    if (firstRender.current) {
      firstRender.current = false;
      return;
    }
    document.querySelector<HTMLElement>("main h1")?.focus();
  }, [path]);

  return (
    <div className="shell">
      <header className="topbar">
        <a href="#/" className="logo">
          RETROGAMELOG
        </a>
        <nav aria-label="Principal" className="nav">
          <a href="#/juegos">Buscar juegos</a>
          {token ? (
            <>
              <a href="#/mi-registro">Mi registro</a>
              <a href="#/historial">Mi historial</a>
              <a href="#/cuenta">Mi cuenta</a>
              <button type="button" className="btn" onClick={logOut}>
                Cerrar sesión
              </button>
            </>
          ) : (
            <>
              <a href="#/entrar">Entrar</a>
              <a href="#/registro">Registrarse</a>
            </>
          )}
        </nav>
        <Switch
          label="Modo oscuro"
          checked={theme === "dark"}
          onChange={toggleTheme}
        />
      </header>
      <main className="page">{page}</main>
    </div>
  );
}
