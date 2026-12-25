# Repository Standards

Este repositorio sigue el flujo estándar de trabajo personal:

## Branching

- Nunca hacer push directo a `main`
- Usar ramas como `feat/*`, `fix/*`, `chore/*`, `docs/*`, `refactor/*`
- Integrar cambios mediante Pull Request

## Pull Requests

- Todo cambio debe pasar por PR
- Resolver conversaciones antes de merge
- En repos públicos, aplicar Classic Branch Protection si GitHub lo permite
- En repos privados Free personales, la protección local via hook sigue siendo obligatoria porque GitHub puede no enforcear reglas del servidor

## Checks, tests y auto-merge

- Ningún PR debe mergearse sin checks funcionales reales
- Todo repo debe tener al menos un workflow de validación útil para su stack
- Auto-merge solo se habilita cuando PR validation y checks funcionales ya existen y pasan
- Si GitHub Copilot code review está disponible por plan/licencia, se activa como capa extra de review
- CodeRabbit revisa cada PR automáticamente vía `.coderabbit.yaml`. **CodeRabbit comenta; los workflows de seguridad bloquean.** Si querés que también bloquee, activá `reviews.auto_approvals.enabled` en el archivo

### Ejemplos de check funcional por stack

- Flutter → `flutter test`
- Go → `go test ./...`
- Python → `pytest`
- Node → `npm test`
- Repos de scripts/herramientas → lint/checks relevantes del propio repo

La regla universal no es un mismo comando.
La regla universal es que exista validación real antes de merge automático.

## Release Please

El uso de `release-please` es obligatorio en proyectos nuevos y forma parte de la definición base del repositorio.

### Reglas

- `feat:` genera incremento minor
- `fix:` genera incremento patch
- `!` o `BREAKING CHANGE:` genera major
- `docs:`, `chore:`, `refactor:` normalmente no disparan release funcional

### Flujo

1. Trabaja en una rama
2. Abre PR
3. Espera checks y review automático si aplica
4. Auto-merge cierra el PR cuando todo pasa
5. `release-please` crea o actualiza Release PR
6. Al mergear ese PR se publica tag/release

## Protección de main

### Siempre

- Hook local `pre-push` bloqueando `main`
- PR template con checklist de release y validación

### En repos públicos

Aplicar además Classic Branch Protection con:

- Require a pull request before merging
- Require conversation resolution before merging
- Require status checks before merging
- Require branches to be up to date before merging
- Apply to administrators
- No force pushes
- No deletions
- Required approvals: 0 para solo-dev

## Nota de solo-dev

No configurar `1 approval required` si eres la única persona programando, porque GitHub no permite aprobar tu propio PR y terminarás bloqueando el flujo.

## Seguridad

Estas reglas no son opcionales, y cada una tiene una herramienta que la hace cumplir sola. No dependen de que alguien se acuerde.

### Secretos

- Nunca se escribe una contraseña, una clave ni un token en el código. Solo variables de entorno o secretos de GitHub.
- El `.gitignore` ignora los archivos de credenciales, incluidos los de nombre en español (`credenciales*`, `secretos*`, `contrasenas*`). El archivo de ejemplo (`.env.example`) **sí** se versiona, porque no tiene valores reales.
- El workflow `gitleaks` revisa cada cambio y **falla** si encuentra un secreto. También corre una vez por semana, porque un secreto pudo haber entrado antes de que existiera este chequeo.
- **Si un secreto llegó a un commit, se considera comprometido: hay que rotarlo.** Borrar la línea no alcanza. En el historial sigue estando, y en un repo público ya lo vio cualquiera.

### Dependencias

- El archivo de versiones exactas (`package-lock.json`, `go.sum`, `pubspec.lock`) se versiona, y la instalación es reproducible.
- `dependabot` avisa cada semana si alguna herramienta o librería tiene una versión nueva, y abre un PR.
- `audit` compara lo que **ya tenés** contra la lista pública de librerías con fallas conocidas, y falla en severidad alta. Son dos preguntas distintas: una es "¿salió algo nuevo?", la otra es "¿lo que tengo está fallado hoy?".

### Análisis estático

- `codeql` revisa el código buscando formas conocidas de escribir cosas inseguras.
- **Solo entiende algunos lenguajes.** Dart/Flutter, shell y PowerShell quedan afuera. Si tu proyecto es de esos, el chequeo corre y no encuentra nada: no es un error, es un hueco conocido.
- Solo funciona en repos **públicos**. En privados necesita una licencia paga, así que no se instala.
- Si el repo todavía no tiene código, el chequeo se saltea solo en vez de fallar. Un proyecto nuevo no nace con el CI en rojo.

### Review automático (CodeRabbit)

- El archivo `.coderabbit.yaml` de la raíz configura al revisor: perfil `chill`, sin poema, sin `finishing touches` que escriban código, y con las herramientas de seguridad del diff prendidas (`gitleaks`, `trufflehog`, `semgrep`, `opengrep`, `osvScanner`, `trivy`, `checkov`, `actionlint`, `zizmor`, `presidio`).
- **El archivo solo no revisa nada**: hace falta el CodeRabbit GitHub App instalado con acceso al repo. Se verifica con `gh pr checks <PR> | grep -i coderabbit`.
- Lockfiles, `dist/`, `build/` y binarios quedan fuera del review: un diff de `package-lock.json` no tiene hallazgos, solo ruido.
- Plan: gratis y completo en repos **públicos** (plan OSS). En **privados** el plan gratis devuelve solo resúmenes con límite por hora.
- Se puede hablar con el bot dentro del PR (`@coderabbitai review`, `@coderabbitai help`), pero un hallazgo se arregla con un commit humano: este repo no deja que un bot escriba el código.

### Capa nativa de GitHub

Lo que GitHub hace solo, sin archivos en el repo. Se prende una vez por repositorio y no hay workflow que lo reemplace:

- **Secret scanning + push protection** en repos públicos: el push con un secreto se rechaza antes de entrar al historial. En privados Free no está disponible, y ahí la protección es `gitleaks` en CI más el hook `pre-push`.
- **Dependabot alerts y security updates** prendidos en todos los repos: es lo que convierte una alerta en un PR de arreglo.
- **Token por defecto de solo lectura** en Actions, y **acciones pinneadas por SHA exigidas** por el repositorio.
- **Branch protection** solo en repos públicos: en privados de un plan personal Free la API devuelve 403, y la protección real es el hook local.

### Validación de pull requests

- Todo PR referencia un issue aprobado (`status:approved`) con `Closes #N`, lleva exactamente un label `type:*` y sus commits siguen Conventional Commits. El workflow `pr-validation` lo valida solo, y un PR de bot (release-please, dependabot) se salta esos checks.
- El mismo workflow falla si el PR deja rutas que solo existen en la máquina de quien escribe: homes absolutos con un usuario real (`/home/<usuario>/`, `C:\Users\<nombre>\`, `/Users/<nombre>/`), montajes de WSL con una letra de disco real, y las carpetas de configuración local de Pi y de gentle-shell, en texto plano o escapadas (`file://`, `%2F`, `\/`). También revisa los mensajes de commit. Se reemplazan por su forma genérica (`~`, `$HOME`, rutas relativas al repo).
- No hay allowlist por archivo: permitir un archivo entero dejaría pasar una ruta real nueva escrita adentro. Un doc que necesite nombrar esas rutas las escribe con marcadores (`/home/<usuario>/`, `/mnt/<disco>/...`), que el check acepta.

### Permisos y versiones exactas

- Cada workflow declara sus permisos, y los mínimos. La llave abre lo que ese trabajo necesita, no toda la casa. El permiso por defecto del repo es de solo lectura.
- Cada acción de GitHub se referencia por **versión exacta**, nunca por "la última". Así, si alguien toma el control de esa herramienta, no puede cambiar qué significa "la última" y meter código sin que nadie lo revise.

### Si un chequeo de seguridad no corre

**No se mergea.** Un chequeo ausente no es un chequeo aprobado. Si un workflow de seguridad falló, se rompió o se salteó sin motivo, el cambio no pasa.
