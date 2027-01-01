# Plan: control de la alimentación en HipertroFit

Estado (30-12-2026): **fases 0 a 4 implementadas**, más las medidas y los textos con referencias
(fase 4b), a falta de probarlas en un móvil real. La fase 5 está pendiente. El estudio de apps, críticas
y literatura, con las mejoras priorizadas, está en [ESTUDIO_NUTRICION.md](ESTUDIO_NUTRICION.md).

## 1. Resumen

- **OpenNutriTracker no se puede incrustar**: es una app Flutter/Dart y HipertroFit es React. Se
  aprovechan sus **fuentes de datos** y su diseño funcional, y se escribe un módulo propio.
- "La base de datos de OpenNutriTracker" son en realidad dos piezas: **Open Food Facts (OFF)** para
  productos con código de barras y un **Supabase propio del autor** con alimentos genéricos (USDA
  de EE. UU. y BLS alemán). Ese Supabase no tiene nombres en español, así que iremos a las fuentes.
- El núcleo es un **catálogo español que se busca en el propio móvil**, sin conexión: 595 alimentos
  básicos y 105.909 productos (2,9 MB). La API de OFF queda como respaldo.
- Lo que MyFitnessPal no puede hacer es la **fusión**: objetivos que siguen tu mesociclo, tu peso
  real y tu día de entreno o descanso. Ahí está el valor frente a usar dos apps.
- No hacen falta servidor ni dependencias npm nuevas.

## 2. Qué se ha investigado

### Proyectos libres

| Proyecto | Licencia | Qué aporta | Uso |
|---|---|---|---|
| [OpenNutriTracker](https://github.com/simonoppowa/OpenNutriTracker) | GPL-3.0 | Diario, recetas, tendencias, fórmulas citadas, fallos ya resueltos con OFF | Referencia, sin copiar código |
| [OpenNutriTracker-Backend](https://github.com/simonoppowa/OpenNutriTracker-Backend) | GPL-3.0 | Conversión de USDA/BLS a 24 nutrientes comunes | Referencia para nuestro script |
| [OpenCalorieTracker](https://github.com/mastekator/OpenCalorieTracker) | AGPL-3.0 | PWA en TypeScript: validación de códigos, raciones, micros | Referencia cercana a nuestro stack |
| [schautrack](https://github.com/schaurian/schautrack) | AGPL-3.0 | Katch-McArdle con % graso, planificador de peso | Referencia |
| [wger](https://github.com/wger-project/wger) | AGPL-3.0 | Entreno y nutrición en una app: plan frente a diario | Modelo de datos |
| [BISS](https://github.com/interias/BISS), [eats](https://github.com/johnste/eats) | MIT | Lectura de etiquetas con IA, servidor MCP de comidas | Reutilizable citando la licencia |
| [SparkyFitness](https://github.com/CodeWithCJ/SparkyFitness) | **No comercial** | El más completo | Solo ideas: **no copiar código** |

**Por qué no copiar código GPL/AGPL ajeno**, aunque HipertroFit sea AGPL: `NOTICE.md` recoge una
excepción para tiendas de apps que solo cubre el código del titular. Código de terceros sin esa
excepción la dejaría sin efecto. Las fórmulas y los datos no tienen ese problema.

### Fuentes de alimentos

| Fuente | Contenido | Licencia | Decisión |
|---|---|---|---|
| **Open Food Facts** | 4,98 M productos; 364.592 vendidos en España | ODbL (atribución y compartir igual) | **Principal** |
| **USDA** Foundation, SR Legacy, FNDDS | 13.649 alimentos, casi todos con macros y medidas caseras; en inglés | CC0 | **Genéricos**, traducidos |
| **CIQUAL** (Francia) | Unos 3.200 alimentos europeos | Licence Ouverte (confirmar en la edición vigente) | Reserva, para huecos |
| **BEDCA** (España) | Alimentos españoles | Uso personal, educativo o no comercial; no permite modificar los datos; lo demás, con autorización | **No incluir** sin permiso escrito |
| BLS (Alemania) | Unos 7.100 alimentos | CC BY 4.0 | No aporta español |

### Mediciones propias

Sobre el volcado oficial de OFF del 22-12-2026:

| Productos vendidos en España | Cantidad |
|---|---|
| Total | 364.592 |
| Con nombre, kcal y tres macros | 262.567 (72 %) |
| Descartados porque las kcal no cuadran con los macros | 14.681 |
| **Utilizables** | **247.886** |
| Con tamaño de ración informado (entre los 262.567) | 29.889 (11 %) |

| Paquete | Productos | Descarga (gzip) | Preparar | Buscar |
|---|---|---|---|---|
| Completo | 247.886 | 7,4 MB | 367 ms | 11-21 ms |
| Escaneado alguna vez | 112.693 | 3,6 MB | 186 ms | 6-8 ms |
| Popular (3 o más escaneos) | 24.707 | 0,8 MB | 33 ms | 2 ms |

Los tiempos son de Node en un servidor; en un móvil serán mayores y hay que medirlos. Marcas con más
fichas: bonÀrea (11.216), Hacendado (8.664), Carrefour, Eroski, Dia y Lidl.

### Lo que condiciona el diseño

1. **La API de OFF no sirve para buscar mientras se escribe.** Su documentación fija 10 búsquedas/min
   y 15 lecturas de producto/min por IP, y avisa de bloqueo.
2. **La API v2 está obsoleta**; hay que usar la v3. Probada: responde y admite llamadas desde el
   navegador (CORS abierto), así que no hace falta pasar por nuestro servidor.
3. **El buscador nuevo de OFF no filtra por país.** "Yogur griego" devuelve marcas americanas. Es la
   razón principal para tener catálogo local.
4. **Casi nada trae ración**: la app debe recordar la última cantidad usada de cada alimento.
5. **OFF es colaborativo**: hay errores, y hace falta validar y poder corregir.

## 3. Funciones frente a MyFitnessPal

| Función | MyFitnessPal | HipertroFit | Fase |
|---|---|---|---|
| Diario por comidas, buscador, kcal y macros | Gratis | Sí | 1 |
| Alimentos propios, recientes, favoritos, añadido rápido | Gratis | Sí | 1 |
| Copiar comida o día | Sí | Sí | 1 |
| Escáner de código de barras | Premium | Sí, gratis | 2 |
| Macros en gramos | Premium | Sí, y en g/kg de peso | 1 |
| Recetas y comidas guardadas | Gratis | Sí | 3 |
| Objetivos distintos por día | Premium | **Automáticos según el entreno** | 3 |
| Objetivos por comida | Premium | Sí, en % del día | 3 |
| Hora de cada comida | Premium | Pendiente | 5 |
| Agua, fibra, azúcar, saturadas, sal | Parcial | Sí | 3 |
| Informes y tendencias | Parcial | Sí, junto a fuerza y volumen | 4 |
| Registro por voz, texto o foto | Premium | Sí, con tu propia clave de IA | 5 |
| Ayuno intermitente | Premium | Opcional | 5 |
| Planificador de menús, lista de la compra | Premium+ | Versión sencilla | 5 |
| Red social, anuncios | Sí | No | - |

No igualaremos el tamaño de su base de datos ni sus integraciones con relojes.

## 4. La fusión con el entrenamiento

1. **Objetivo inicial.** Gasto estimado con sexo, edad, altura, peso y actividad; proteína y grasa en
   g/kg; el resto, carbohidratos. Valores por defecto para volumen, de
   [Iraki et al. 2019](https://pmc.ncbi.nlm.nih.gov/articles/PMC6680710/): superávit del 10-20 %,
   subir 0,25-0,5 % del peso por semana, proteína 1,6-2,2 g/kg, grasa 0,5-1,5 g/kg y al menos
   3-5 g/kg de carbohidratos. Para definición,
   [Helms et al. 2014](https://link.springer.com/article/10.1186/1550-2783-11-20): bajar 0,5-1 % del
   peso por semana.
2. **Gasto real aprendido.** Con pesajes y diario:
   `gasto = kcal medias ingeridas − (cambio de peso tendencial en kg × 7700 / días)`. Solo se propone
   un ajuste con 14 días o más y al menos el 80 % registrado, con tope de 200 kcal por ajuste y
   **siempre con tu confirmación**, como ya hacen los cambios de rutina. Los días a medias no cuentan,
   los errores de báscula y los saltos bruscos de agua se apartan de la tendencia, y el resultado pesa
   más o menos según lo precisos que sean los datos (`lib/expenditure.js`). No se propone nada en una
   descarga, ni se usa la primera semana tras cambiar de meta.
3. **Día de entreno y de descanso.** El plan semanal o el microciclo decide el tipo de día y reparte
   los carbohidratos, manteniendo la media semanal (lunes a domingo). Apagado por defecto; se elige
   una diferencia del 10 o del 20 % (`lib/food-day.js`).
4. **Mesociclo.** En la descarga se mantiene la proteína y no se recorta de golpe. El informe del
   mesociclo muestra kcal y proteína medias junto a la progresión.
5. **Estancamientos.** Si un ejercicio se estanca y además hay déficit o poca proteína, la tarjeta lo
   indica como posible causa, no como diagnóstico (`stallCauses` en `lib/nutrition-stats.js`). Hacen
   falta 14 días completos de 28, y no se habla de déficit si el peso está subiendo.
6. **Coach, análisis con IA y MCP** reciben un resumen (medias y adherencia), no cada comida, y con
   consentimiento aparte: un solo interruptor, apagado por defecto (`S.coach.share.nutrition`).
7. **Sin doble conteo.** Con un nivel de actividad fijo, las kcal del entreno no se suman: ya están
   en el gasto. Como alternativa (`lib/activity.js`), se parte de un día sin actividad y se suman los
   pasos apuntados y las pesas registradas de cada día; entonces no se reparten carbohidratos aparte.

**Límites de seguridad:** solo adultos; aviso cuando el objetivo sea muy bajo o la bajada muy rápida;
sin mensajes de culpa ni rachas de restricción; texto que aclare que no es consejo médico.

## 5. Arquitectura

### Datos en `S` (sincronizados)

```js
nutrition: { sex, birthYear, heightCm, activity, goal, rate, proteinPerKg, fatPerKg,
             kcalOverride, meals: [{ id, n }],                 // null = sin configurar
             perKgOf, metrics: [id], tips: { id: día }, tipsOff, quiet }
foodLog:   [{ id, d, t, m, src, n, q, u, g, k, p, c, f, fb }]  // una entrada por alimento
myFoods:   [{ id, n, b, ean, k, p, c, f, por: { serv } }]      // valores por 100 g
foodPrefs: { [src]: { q, u, fav, at } }                        // última cantidad y favoritos
recipes:   [{ id, n, servings, weight, items: [] }]            // kind: 'meal' = antigua comida guardada, se lee como receta
water:     { 'YYYY-MM-DD': ml }
```

- Cada entrada **guarda una copia de sus valores**: si OFF cambia la ficha, tu historial no.
- `foodLog` es una lista plana con `id`, no un objeto por día: así dos dispositivos que apuntan
  comidas el mismo día se fusionan alimento a alimento.
- El catálogo **no va en `S`**: es parte de la app y no viaja en copias ni sincronización.

### Módulos

| Archivo | Función |
|---|---|
| `lib/nutrition-math.js` | Gasto, objetivos, reparto, gasto adaptativo |
| `lib/food-log.js` | Añadir, editar, copiar; totales por comida y día |
| `lib/food-search.js` | Normalizar, buscar y ordenar (tuyos → recientes → genéricos → productos) |
| `lib/food-pack.js` | Leer el catálogo |
| `lib/expenditure.js` | Gasto real aprendido y su propuesta |
| `lib/nutrition-stats.js` | Medias para tendencias, mesociclo, estancamientos, IA y MCP |
| `lib/nutrition-metrics.js`, `components/NutritionMetrics.jsx` | Medidas a elegir con su referencia, y lectura de 8 semanas |
| `lib/evidence.js`, `components/Evidence.jsx` | Textos con sus fuentes, la guía y la (i) que los abre |
| `lib/nutrition-tips.js` | El consejo del diario, uno como máximo |
| `lib/food-quiet.js` | Modo sin cifras: proteína en palabras y comidas por tamaño |
| `lib/food-day.js` | Objetivos de día de entreno y de descanso, agua |
| `lib/calorie-bank.js`, `components/CalorieBank.jsx` | Bolsa de calorías de la semana: lo que sobra un día sirve para otro, y lo que se pasa se compensa |
| `lib/recipes.js` | Recetas |
| `lib/food-parts.js`, `components/FoodParts.jsx` | Receta ya registrada: se despliega y se edita solo en ese día |
| `lib/food-move.js`, `components/FoodDrag.jsx`, `sheets-food-move.jsx` | Mantener pulsado en el diario: arrastrar entre comidas y recetas, o eliminar, copiar, cortar y pegar; pregunta si llevar el cambio a la receta |
| `lib/off.js` | OFF v3: límite de peticiones, unidades, validación |
| `lib/barcode.js`, `lib/scanner.js` | Validar EAN/UPC y saber qué alimento es; leer con la cámara |
| `lib/label-camera.js`, `lib/nutrition-label.js` | Fotografiar la tabla nutricional y sacar de ella los valores por 100 g |
| `views/Nutrition.jsx` | Las tres vistas del módulo, hechas con las mismas piezas |
| `components/FoodDay.jsx`, `FoodShelf.jsx`, `FoodTrends.jsx` | Piezas del día; alimentos propios; evolución |
| `sheets-food.jsx` | Buscar, cantidad, alimento propio, receta |
| `sheets-goals.jsx`, `lib/nutrition-goals.js` | Objetivos por partes, cómo se guardan y qué vista se usa |
| `sheets-nutrition.jsx` | Los ajustes del módulo, los mismos desde las tres vistas y desde Ajustes |
| `scripts/build-food-pack.mjs` | Genera los catálogos desde OFF y USDA |

Todos los `lib/` llevan su test. El módulo se activa o desactiva con `lib/modules.js`.

### Escáner

- **Android:** plugin Java propio (`BarcodeScannerPlugin.java`) sobre el lector de códigos de Google
  Play services, igual que `GoogleDrivePlugin.java`. No requiere permiso de cámara ni paquete npm.
  Google descarga el lector una vez, al instalar la app.
- **Web en Chrome/Android:** `BarcodeDetector` del navegador, si está disponible.
- **Qué alimento es:** primero los tuyos (corregir un producto crea uno propio con su código, que
  prevalece), luego el catálogo y por último OFF. Si no está, se crea con la etiqueta.
- **Etiqueta con la cámara (Android):** si el producto no está, se fotografía su tabla nutricional
  (`NutritionLabelPlugin.java`). La foto la hace la app de cámara del teléfono, el texto lo lee Google
  Play services en el propio móvil (sin conexión y sin permiso de cámara) y la foto se borra. Los
  valores rellenan el formulario de alimento propio; se guardan solo cuando el usuario los da por
  buenos. La app avisa de lo que no ha podido leer, de cifras que no cuadran y de etiquetas que solo
  dan la ración. En la web y en iPhone se teclean.
- **Etiqueta que solo da una ración, o que no aclara de qué es:** se elige «De una ración» y se indica
  cuánto pesa o cuántas entran en 100 g. Admite operaciones (`250/8`, un paquete de 250 g con 8
  tortillas) y al guardar se pasa todo a 100 g.
- **Códigos de tienda** (EAN-13 que empieza por 2, lo pesado en mostrador): llevan el peso o el
  precio, así que cada paquete tiene otro. La app lo avisa.
- **iPhone:** Safari no lo ofrece; se teclea el código. Se puede añadir después `zxing-wasm`.

### Catálogo

- **Genéricos**: 595 alimentos habituales de USDA con nombre español revisado y medidas caseras
  (huevo, cucharada, rebanada). Incluidos en la app. La lista está en
  `frontend/scripts/generic-foods.txt`.
- **Productos**: los escaneados alguna vez y sin duplicados, 105.909 en 2,9 MB. Van **dentro de la
  app** (`public/food/products-es.bin`) y no como descarga aparte: ocupan poco, funcionan sin
  conexión desde el primer día en Android y no hay que alojar ni versionar otro fichero. En la web
  se cargan al abrir el buscador por primera vez. Se actualizan regenerando el fichero.
- Un código que no esté se consulta en OFF v3. Buscar en línea será un botón, nunca automático.
- **ODbL:** ambos ficheros van separados, el de OFF se publica bajo ODbL y la app muestra
  "© Open Food Facts contributors" con enlace. Se añade a `NOTICE.md`.

### Cambios necesarios en lo que ya existe

| Dónde | Problema | Solución |
|---|---|---|
| `hasData()` en `useStore.js` | Un dispositivo que solo tenga comidas se considera vacío y se sobrescribe al sincronizar | Hecho: incluye `foodLog`, `myFoods`, `recipes` y `water` |
| `sync-merge.js` | `water` y `foodPrefs` se tomarían enteros de un lado | Hecho: `foodPrefs` en `MAP_KEYS` y `foodLog` en `SORT_KEY` y `water` en `MAP_KEYS`. Si dos dispositivos apuntan agua el mismo día sin sincronizar, queda la cifra del último |
| Copias en Drive | Cada cambio sube una copia completa y se guardan 100: con 10-15 apuntes al día cubrirían alrededor de una semana | Hecho: si solo cambia la comida, una copia por hora como mucho; cualquier otro cambio la lleva consigo |
| Tamaño del estado | 15 alimentos/día suman en torno a 1 MB/año; el navegador suele limitar a unos 5 MB y la API rechaza más de 5 MB | **Hecho en el dispositivo:** pasados 1,5 MB, los meses antiguos van a IndexedDB (`lib/cold-diary.js`). Queda el límite de la API: se envía el estado entero, así que con cuenta en un servidor propio hay sitio para unos 3 años de diario y entrenos |
| Traducciones | Hay 14 idiomas; solo el español está al día, el resto cae al inglés desde antes | Textos en inglés y español en cada fase |

## 6. Fases

Cada fase se puede publicar y usar por sí sola.

**Fase 0 - Catálogo.** Script de generación, genéricos en español, validación y publicación.
*Hecho cuando:* 50 alimentos y productos habituales tuyos aparecen entre los cinco primeros
resultados, y la búsqueda va fluida en tu móvil.

**Fase 1 - Diario.** Objetivos, pantalla del día, buscador, cantidades, alimentos propios, recientes,
favoritos, añadido rápido, copiar. Incluye los cambios de sincronización y de copias.
*Hecho cuando:* se registra un día entero sin conexión y dos dispositivos se fusionan sin perder nada.

**Fase 2 - Escáner.** Plugin Android, navegador, código manual y alta de productos que falten.
*Hecho cuando:* 20 productos reales de tu despensa se leen o se dan de alta.

**Fase 3 - Fusión.** Recetas, comidas guardadas, agua, objetivos por tipo de día, gasto adaptativo.
*Hecho cuando:* los tests cubren semanas con días sin registrar, saltos de peso y descargas.

**Fase 4 - Análisis.** Tendencias, informe del mesociclo, estancamientos, Coach, exportación IA y MCP.
*Hecho cuando:* las mismas medias salen en la app, el Coach y el MCP, y ninguna incluye un alimento.

**Fase 4b - Medidas y ciencia.** Medidas elegibles, lectura de 8 semanas, peso ajustado, guía y consejos.
*Hecho cuando:* cada referencia que enseña la app abre su fuente y ninguna medida juzga sin datos.

**Fase 4c - Modo sin cifras.** Comidas, proteína y tendencia en palabras, sin calorías.
*Hecho cuando:* ninguna pantalla de nutrición enseña calorías, y al apagarlo todo vuelve igual.

**Fase 4d - Repetir con menos toques.** Copiar alimentos sueltos de cualquier día, «Copiar a hoy» y añadidos
rápidos favoritos (`foodPrefs['q:nombre']`, con sus totales).
*Hecho cuando:* se copia un alimento sin copiar toda su comida, y el día de origen no cambia.

**Fase 4e - Sitio para años de diario.** Los meses antiguos, en IndexedDB; en memoria, la sincronización y las
copias, el diario sigue entero. nginx acepta 5 MB en `/api/` (antes, 1 MB).
*Hecho cuando:* cuatro años de diario se guardan, se editan y se recuperan al reabrir.

**Fase 4f - Descansos de dieta.** Días a mantenimiento dentro de un déficit, con cada descarga o en fechas
elegidas (`lib/diet-break.js`).
*Hecho cuando:* el objetivo del día sigue al microciclo de descarga y la báscula de esos días no cambia el gasto.

**Fase 4g - Tres vistas.** A, el día en lista; B, cuatro apartados; C, todo en una pantalla. Se elige en los
ajustes de Nutrición (`S.nutrition.layout`). Lo común es igual en las tres: la cabecera, con la guía y los ajustes en
el mismo sitio, la fila del día y una sola hoja de ajustes (`sheets-nutrition.jsx`), que también se abre desde Ajustes. Los objetivos se editan por partes y el anillo de calorías separa las del plan
de las que suman los pasos y las pesas.
*Hecho cuando:* desde cualquiera de las tres se llega a todo, y cambiar de vista no toca ningún otro dato.

**Fase 4h - Bolsa de calorías.** La semana (de lunes a domingo) como una sola cuenta: lo que no se come un día queda
para otro, y lo que se come de más se reparte entre los que quedan, con un tope del 15 % del día y sin bajar del
mínimo de energía. Se activa en Objetivos y no cambia el objetivo de ningún día. Un día sin diario completo no cuenta.
*Hecho cuando:* un día a medias no aparece como ahorro y cambiar de objetivo a mitad de semana no mueve lo ya ahorrado.

**Fase 5 - Opcional.** Texto, voz o foto con IA; lectura de etiquetas; Health Connect; ayuno; menús y
lista de la compra; importar el CSV de MyFitnessPal.

## 7. Riesgos

| Riesgo | Respuesta |
|---|---|
| Datos erróneos en OFF | Validación, aviso visible y corrección propia que prevalece |
| Registrar cansa y se abandona | Recientes, copiar comida y última cantidad desde la fase 1 |
| Traducir mal un alimento o "crudo/cocido" | Lista corta revisada y estado siempre en el nombre |
| El gasto adaptativo falla con diarios incompletos | Exigir cobertura mínima y pedir confirmación |

## 8. Decisiones pendientes

1. **Dónde va la pestaña.** Decidido: *Nutrición* sustituye a *Ejercicios*, que se abre desde
   *Plan*. Con el módulo apagado (Ajustes), la barra queda como antes.
2. **Uso previsto.** Si la app puede llegar a ser comercial, BEDCA queda descartada sin autorización.
   El plan ya funciona sin ella.

## Fuentes

- Open Food Facts: [API y límites](https://openfoodfacts.github.io/openfoodfacts-server/api/),
  [datos](https://world.openfoodfacts.org/data),
  [ODbL](https://opendatacommons.org/licenses/odbl/1.0/)
- [USDA FoodData Central](https://fdc.nal.usda.gov/download-datasets/)
- [BEDCA, condiciones de uso](https://www.bedca.net/bdpub/UsoBD.pdf)
- [CIQUAL en data.gouv.fr](https://www.data.gouv.fr/datasets/5369a15fa3a729239d2065b7/)
- MyFitnessPal: [diferencias entre planes](https://support.myfitnesspal.com/hc/en-us/articles/34889191368077-The-difference-between-Free-Premium-and-Premium),
  consultadas a través del buscador, sin abrir la página
- Agua: ingesta adecuada de la EFSA, 2,5 l (hombres) y 2,0 l (mujeres) en total, de los que un 80 %
  es bebida, según el [portal de la Comisión Europea](https://knowledge4policy.ec.europa.eu/node/11283_de)
  y [este estudio](https://pmc.ncbi.nlm.nih.gov/articles/PMC5409722/), no el dictamen original
- Iraki et al. 2019 y Helms et al. 2014: cifras tomadas del resumen, no del texto completo
- [BarcodeDetector en caniuse](https://caniuse.com/mdn-api_barcodedetector)
