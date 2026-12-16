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

## Configuración

Las variables se leen al arrancar la aplicación, nunca al compilar. Usa [`.env.example`](.env.example) como guía y crea tu propio `.env` local. Ese archivo no se sube a git y nunca debe contener valores reales en el repositorio.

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
