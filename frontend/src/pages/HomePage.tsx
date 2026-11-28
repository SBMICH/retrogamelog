import { ApiStatus } from "../components/ApiStatus";
import { Window } from "../components/Window";

export function HomePage() {
  return (
    <Window title="Bienvenido" titleId="home-title" level={1}>
      <h2 className="page-title">Tu diario de videojuegos retro</h2>
      <p>Lleva el registro de lo que juegas, lo que terminas y lo que te espera.</p>
      <ApiStatus />
    </Window>
  );
}
