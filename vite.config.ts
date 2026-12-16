import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react-swc";
import path from "path";
import { componentTagger } from "lovable-tagger";

const HML_PROJECT_REF = "xqujubbqcfqxkfczbidq";
const PROD_PROJECT_REF = "bfqidoduceusbqlnrsol";

export function isHomologacaoBuildEnv(supabaseUrl?: string): boolean {
  const url = String(supabaseUrl || "").toLowerCase();
  if (!url || url.includes(PROD_PROJECT_REF)) return false;
  return url.includes(HML_PROJECT_REF);
}

// Transformação build-time exclusiva de Homologação (ícones âmbar, manifest-hml.json, título e splash HML)
// Em Produção (bfqidoduceusbqlnrsol), preserva 100% do index.html original sem qualquer modificação.
function hmlBrandingHtmlPlugin(isHmlBuild: boolean) {
  return {
    name: "ubt-hml-branding-html",
    transformIndexHtml(html: string) {
      if (!isHmlBuild) return html;

      return html
        .replace(/<meta name="theme-color" content="[^"]*"\s*\/>/i, '<meta name="theme-color" content="#F59E0B" />')
        .replace(/<title>[^<]*<\/title>/i, "<title>UBT Homologação</title>")
        .replace(
          /<meta property="og:title" content="[^"]*"\s*\/>/i,
          '<meta property="og:title" content="UBT Homologação" />',
        )
        .replace(
          /<meta property="og:image" content="[^"]*"\s*\/>/i,
          '<meta property="og:image" content="/icons/icon-hml-512.png?v=80" />',
        )
        .replace(
          /<link rel="icon" type="image\/png" href="[^"]*"\s*\/>/i,
          '<link rel="icon" type="image/png" href="/icons/icon-hml-192.png?v=80" />',
        )
        .replace(
          /<link rel="apple-touch-icon" href="[^"]*"\s*\/>/i,
          '<link rel="apple-touch-icon" href="/icons/apple-touch-icon-hml.png?v=80" />',
        )
        .replace(
          /<link rel="manifest" href="[^"]*"\s*\/>/i,
          '<link rel="manifest" href="/manifest-hml.json?v=80" />',
        )
        .replace(
          ".ubt-boot-splash {",
          ".ubt-boot-splash { flex-direction: column; gap: 18px; background: #18100A !important;",
        )
        .replace(
          ".ubt-boot-circle {",
          ".ubt-boot-circle { box-shadow: 0 0 0 5px rgba(245,158,11,0.9), 0 14px 44px rgba(0,0,0,0.55) !important;",
        )
        .replace(
          "        </div>\n      </div>\n    </div>",
          `        </div>
        <div style="display:flex;flex-direction:column;align-items:center;gap:6px;">
          <span style="display:inline-block;padding:6px 18px;border-radius:9999px;background:#F59E0B;color:#09090B;font-family:Syne,sans-serif;font-weight:800;font-size:14px;letter-spacing:0.2em;text-transform:uppercase;">HOMOLOGAÇÃO</span>
          <span style="color:rgba(254,243,199,0.8);font-family:DM Sans,sans-serif;font-size:12px;">Ambiente de Testes</span>
        </div>
      </div>
    </div>`,
        );
    },
  };
}

// Dynamic PWA Manifest Plugin
function dynamicManifestPlugin() {
  const manifestData = {
    short_name: "UBT",
    name: "UBT — O Superapp do Trabalhador",
    icons: [
      {
        src: "/favicon.png?v=69",
        sizes: "512x512",
        type: "image/png",
        purpose: "any maskable",
      },
      {
        src: "/pwa-192x192.png?v=69",
        sizes: "192x192",
        type: "image/png",
        purpose: "any maskable",
      },
      {
        src: "/pwa-512x512.png?v=69",
        sizes: "512x512",
        type: "image/png",
        purpose: "any maskable",
      },
    ],
    start_url: "/?source=pwa",
    scope: "/",
    id: "/?source=pwa",
    background_color: "#0B1B3E",
    theme_color: "#0B1B3E",
    display: "standalone",
    orientation: "portrait",
  };

  return {
    name: "dynamic-pwa-manifest",
    configureServer(server: any) {
      server.middlewares.use((req: any, res: any, next: any) => {
        if (
          req.url &&
          (req.url.startsWith("/manifest-prod-v2.json") || req.url.startsWith("/manifest.json"))
        ) {
          res.setHeader("Content-Type", "application/json");
          res.setHeader("Cache-Control", "no-cache, no-store, must-revalidate");
          res.end(JSON.stringify(manifestData, null, 2));
          return;
        }
        next();
      });
    },
    generateBundle(this: any) {
      this.emitFile({
        type: "asset",
        fileName: "manifest-prod-v2.json",
        source: JSON.stringify(manifestData, null, 2),
      });
      this.emitFile({
        type: "asset",
        fileName: "manifest.json",
        source: JSON.stringify(manifestData, null, 2),
      });
    },
  };
}

// https://vitejs.dev/config/
export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  const effectiveSupabaseUrl = process.env.VITE_SUPABASE_URL || env.VITE_SUPABASE_URL || "";
  const isHmlBuild = isHomologacaoBuildEnv(effectiveSupabaseUrl);

  return {
    server: {
      host: "::",
      port: 8080,
      hmr: {
        overlay: false,
      },
    },
    plugins: [
      react(),
      dynamicManifestPlugin(),
      hmlBrandingHtmlPlugin(isHmlBuild),
      mode === "development" && componentTagger(),
    ].filter(Boolean),
    resolve: {
      alias: {
        "@": path.resolve(__dirname, "./src"),
      },
      dedupe: [
        "react",
        "react-dom",
        "react/jsx-runtime",
        "react/jsx-dev-runtime",
        "@tanstack/react-query",
        "@tanstack/query-core",
      ],
    },
    build: {
      target: "es2022",
      commonjsOptions: { transformMixedEsModules: true },
      rollupOptions: {
        output: {
          manualChunks: undefined,
          entryFileNames: "assets/[name]-[hash].js",
          chunkFileNames: "assets/[name]-[hash].js",
          assetFileNames: "assets/[name]-[hash].[ext]",
        },
      },
    },
  };
});
