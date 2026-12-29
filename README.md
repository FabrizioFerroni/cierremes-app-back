# Cierre Mes

API del backend de Cierre Mes (NestJS, TypeORM, PostgreSQL y Redis para la caché de lectura).

## Versión del software

**1.0.0**

Se consulta en el campo `version` de [`package.json`](package.json).

> **Pendiente:** mostrar la versión en tiempo de ejecución (por ejemplo en el endpoint de estado). Todavía no está implementado.

## Instalación

```bash
npm install
```

`npm install` activa los hooks de git (husky): antes de cada push corren los tests unitarios y de integración.

## Configuración

Las variables se leen al arrancar la aplicación, nunca al compilar. Usa [`.env.example`](.env.example) como guía y crea tu propio `.env` local. Ese archivo no se sube a git y nunca debe contener valores reales en el repositorio.

## CORS

El navegador consulta antes de cada petición cruzada (preflight `OPTIONS`). Se configura con variables de entorno, todas opcionales (valores de ejemplo en [`.env.example`](.env.example)):

| Variable | Qué hace | Por defecto |
| --- | --- | --- |
| `FRONT_HOST` | Orígenes del frontend permitidos, separados por coma (ej. `http://localhost:4200,https://app.ejemplo.com`). Se responde solo al origen de la petición que coincide; si no está en la lista, no se envía `Access-Control-Allow-Origin` | `APP_FRONT_HOST`, o `http://localhost:4200` |
| `HOST_METHODS` | Métodos permitidos | `GET,POST,PUT,PATCH,DELETE,OPTIONS` |
| `HOST_ALLOWED_HEADERS` | Cabeceras permitidas | `Content-Type,Authorization,X-Client-Data` |
| `HOST_CREDENTIALS` | Permite cookies y credenciales (`true` o `false`) | `false` |

`X-Client-Data` es la cabecera con la que el frontend envía el cifrado en el login y el registro. La API la permite siempre: se agrega aunque `HOST_ALLOWED_HEADERS` no la incluya, porque sin ella el navegador bloquea el login. También se expone `Retry-After`.

Comprobación rápida:

```bash
curl -si -X OPTIONS http://localhost:8080/auth/iniciarsesion \
  -H 'Origin: http://localhost:4200' \
  -H 'Access-Control-Request-Method: POST' \
  -H 'Access-Control-Request-Headers: x-client-data'
```

## Ejecución

```bash
# desarrollo
npm run start

# desarrollo con recarga
npm run start:dev

# producción
npm run start:prod
```

## Pruebas

Los tests de integración y e2e usan una base PostgreSQL temporal, nunca la real.

```bash
npm run test              # unitarias
npm run test:integration  # integración
npm run test:e2e          # e2e
npm run lint
npx tsc --noEmit
npm run build
```
