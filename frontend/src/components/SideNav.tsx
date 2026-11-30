interface Item {
  to: string;
  label: string;
  /** Trazo del icono (viewBox 24, línea de 2). Decorativo: el nombre lo da la etiqueta. */
  path: string;
  /** Solo se ve con sesión. */
  private?: boolean;
}

const LEFT: Item[] = [
  { to: "/", label: "Inicio", path: "M4 11l8-7 8 7v9H4zM10 20v-6h4v6" },
  { to: "/juegos", label: "Buscar", path: "M11 18a7 7 0 1 0 0-14 7 7 0 0 0 0 14zM16 16l5 5" },
  { to: "/mi-registro", label: "Mi registro", path: "M5 6h14M5 12h14M5 18h9", private: true },
  {
    to: "/historial",
    label: "Diario",
    path: "M6 4h9a3 3 0 0 1 3 3v13H9a3 3 0 0 1-3-3zM6 17a3 3 0 0 1 3-3h9",
    private: true,
  },
];

const RIGHT: Item[] = [
  {
    to: "/dispositivos",
    label: "Dispositivos",
    path: "M7 3h10v18H7zM9.5 6h5v5h-5zM10 16h.01M14 16h.01",
    private: true,
  },
  { to: "/estadisticas", label: "Números", path: "M5 20V11M12 20V5M19 20v-6", private: true },
  {
    to: "/sugerencia",
    label: "Sugerencia",
    path: "M5 5h14v14H5zM9 9h.01M15 15h.01M15 9h.01M9 15h.01M12 12h.01",
    private: true,
  },
  {
    to: "/cuenta",
    label: "Cuenta",
    path: "M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8zM4 21a8 8 0 0 1 16 0",
    private: true,
  },
];

/** La página actual: la ruta exacta o una hija ("/juegos/5" es de Buscar). Inicio solo es "/". */
function isCurrent(path: string, to: string): boolean {
  return to === "/" ? path === "/" : path === to || path.startsWith(`${to}/`);
}

function Column({
  items,
  label,
  side,
  path,
}: {
  items: Item[];
  label: string;
  side: "left" | "right";
  path: string;
}) {
  if (items.length === 0) return null;
  return (
    <nav aria-label={label} className={`rail rail-${side}`}>
      <ul>
        {items.map((item) => (
          <li key={item.to}>
            <a
              href={`#${item.to}`}
              className="rail-link lift"
              aria-current={isCurrent(path, item.to) ? "page" : undefined}
            >
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="2"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
                focusable="false"
              >
                <path d={item.path} />
              </svg>
              <span className="rail-label">{item.label}</span>
            </a>
          </li>
        ))}
      </ul>
    </nav>
  );
}

/**
 * Iconos a los lados del contenido (en el móvil, una fila encima). Sin sesión solo se ven
 * Inicio y Buscar. Cada icono lleva su etiqueta: visible en escritorio y accesible siempre.
 */
export function SideNav({ path, signedIn }: { path: string; signedIn: boolean }) {
  const visible = (items: Item[]) => items.filter((item) => signedIn || !item.private);
  return (
    <>
      <Column items={visible(LEFT)} label="Principal" side="left" path={path} />
      <Column items={visible(RIGHT)} label="Mis herramientas" side="right" path={path} />
    </>
  );
}
