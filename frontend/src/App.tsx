import { useEffect, useRef } from "react";
import { isValidId } from "./api/ids";
import { useAuth } from "./auth/AuthContext";
import { SideNav } from "./components/SideNav";
import { Switch } from "./components/Switch";
import { Window } from "./components/Window";
import { AccountPage } from "./pages/AccountPage";
import { DevicesPage } from "./pages/DevicesPage";
import { StatsPage } from "./pages/StatsPage";
import { SuggestionPage } from "./pages/SuggestionPage";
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

// Pie del sitio: la fuente de los datos y la vía para pedir que se retire una imagen.
const RETROACHIEVEMENTS_URL = "https://retroachievements.org";
const TAKEDOWN_URL = "https://github.com/SBMICH/retrogamelog/issues";

const NOT_FOUND_TITLE = "Página no encontrada";
const TITLES: Record<string, string> = {
  "/": "Bienvenido",
  "/registro": "Crear cuenta",
  "/entrar": "Iniciar sesión",
  "/cuenta": "Mi cuenta",
  "/juegos": "Buscar juegos",
  "/mi-registro": "Mi registro",
  "/historial": "Mi historial",
  "/dispositivos": "Mis dispositivos",
  "/estadisticas": "Mis estadísticas",
  "/sugerencia": "¿Qué juego ahora?",
};

/** Id numérico de una ruta como "/juegos/12"; null si no es de ese tipo o el id no es válido. */
function idIn(path: string, prefix: string): number | null {
  const match = new RegExp(`^${prefix}/(\\d+)$`).exec(path);
  if (!match) return null;
  const id = Number(match[1]);
  return isValidId(id) ? id : null;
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
    case "/dispositivos":
      page = <DevicesPage navigate={navigate} />;
      break;
    case "/estadisticas":
      page = <StatsPage navigate={navigate} />;
      break;
    case "/sugerencia":
      page = <SuggestionPage navigate={navigate} />;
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
        <div className="nav">
          {token ? (
            <button type="button" className="btn" onClick={logOut}>
              Cerrar sesión
            </button>
          ) : (
            <a href="#/entrar">Entrar</a>
          )}
        </div>
        <Switch
          label="Modo oscuro"
          checked={theme === "dark"}
          onChange={toggleTheme}
        />
      </header>
      <div className="layout">
        <SideNav path={path} signedIn={Boolean(token)} />
        <main className="page">{page}</main>
      </div>
      <footer className="site-footer">
        <p>
          Datos e imágenes de juegos:{" "}
          <a href={RETROACHIEVEMENTS_URL} rel="noopener noreferrer">
            RetroAchievements
          </a>
          .
        </p>
        <p>
          Las carátulas e iconos pertenecen a sus dueños y se muestran solo para identificar cada
          juego.
        </p>
        <p>
          <a href={TAKEDOWN_URL} rel="noopener noreferrer">
            Pedir la retirada de una imagen
          </a>
        </p>
      </footer>
    </div>
  );
}
