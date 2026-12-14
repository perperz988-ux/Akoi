// Datos del juego: países, catálogos de vehículos, ropa, propiedades y conciertos.
// Las marcas de los vehículos son inventadas (inspiradas en superdeportivos reales).

const RAW = {
  europe: 'AL:Albania,DE:Alemania,AD:Andorra,AT:Austria,BE:Bélgica,BY:Bielorrusia,BA:Bosnia y Herzegovina,BG:Bulgaria,CY:Chipre,HR:Croacia,DK:Dinamarca,SK:Eslovaquia,SI:Eslovenia,ES:España,EE:Estonia,FI:Finlandia,FR:Francia,GR:Grecia,HU:Hungría,IE:Irlanda,IS:Islandia,IT:Italia,LV:Letonia,LI:Liechtenstein,LT:Lituania,LU:Luxemburgo,MK:Macedonia del Norte,MT:Malta,MD:Moldavia,MC:Mónaco,ME:Montenegro,NO:Noruega,NL:Países Bajos,PL:Polonia,PT:Portugal,GB:Reino Unido,CZ:República Checa,RO:Rumania,RU:Rusia,SM:San Marino,RS:Serbia,SE:Suecia,CH:Suiza,UA:Ucrania,VA:Vaticano',
  middleeast: 'SA:Arabia Saudita,BH:Baréin,QA:Catar,AE:Emiratos Árabes Unidos,IQ:Irak,IR:Irán,IL:Israel,JO:Jordania,KW:Kuwait,LB:Líbano,OM:Omán,PS:Palestina,SY:Siria,TR:Turquía,YE:Yemen',
  asia: 'AF:Afganistán,AM:Armenia,AZ:Azerbaiyán,BD:Bangladés,MM:Birmania,BT:Bután,BN:Brunéi,KH:Camboya,CN:China,KP:Corea del Norte,KR:Corea del Sur,PH:Filipinas,GE:Georgia,IN:India,ID:Indonesia,JP:Japón,KZ:Kazajistán,KG:Kirguistán,LA:Laos,MY:Malasia,MV:Maldivas,MN:Mongolia,NP:Nepal,PK:Pakistán,SG:Singapur,LK:Sri Lanka,TJ:Tayikistán,TH:Tailandia,TL:Timor Oriental,TM:Turkmenistán,UZ:Uzbekistán,VN:Vietnam',
  northamerica: 'CA:Canadá,US:Estados Unidos,MX:México',
  latam: 'AG:Antigua y Barbuda,AR:Argentina,BS:Bahamas,BB:Barbados,BZ:Belice,BO:Bolivia,BR:Brasil,CL:Chile,CO:Colombia,CR:Costa Rica,CU:Cuba,DM:Dominica,EC:Ecuador,SV:El Salvador,GD:Granada,GT:Guatemala,GY:Guyana,HT:Haití,HN:Honduras,JM:Jamaica,NI:Nicaragua,PA:Panamá,PY:Paraguay,PE:Perú,DO:República Dominicana,KN:San Cristóbal y Nieves,VC:San Vicente y las Granadinas,LC:Santa Lucía,SR:Surinam,TT:Trinidad y Tobago,UY:Uruguay,VE:Venezuela',
  africa: 'DZ:Argelia,AO:Angola,BJ:Benín,BW:Botsuana,BF:Burkina Faso,BI:Burundi,CV:Cabo Verde,CM:Camerún,TD:Chad,KM:Comoras,CG:Congo,CD:República Democrática del Congo,CI:Costa de Marfil,EG:Egipto,ER:Eritrea,ET:Etiopía,GA:Gabón,GM:Gambia,GH:Ghana,GN:Guinea,GQ:Guinea Ecuatorial,GW:Guinea-Bisáu,KE:Kenia,LS:Lesoto,LR:Liberia,LY:Libia,MG:Madagascar,MW:Malaui,ML:Malí,MA:Marruecos,MU:Mauricio,MR:Mauritania,MZ:Mozambique,NA:Namibia,NE:Níger,NG:Nigeria,RW:Ruanda,ST:Santo Tomé y Príncipe,SN:Senegal,SC:Seychelles,SL:Sierra Leona,SO:Somalia,ZA:Sudáfrica,SD:Sudán,SS:Sudán del Sur,SZ:Esuatini,TZ:Tanzania,TG:Togo,TN:Túnez,UG:Uganda,DJ:Yibuti,ZM:Zambia,ZW:Zimbabue',
  oceania: 'AU:Australia,FJ:Fiyi,KI:Kiribati,MH:Islas Marshall,SB:Islas Salomón,FM:Micronesia,NR:Nauru,NZ:Nueva Zelanda,PW:Palaos,PG:Papúa Nueva Guinea,WS:Samoa,TO:Tonga,TV:Tuvalu,VU:Vanuatu',
};

const CITY = {
  AE: 'Dubái', US: 'Nueva York', FR: 'París', IT: 'Roma', EG: 'El Cairo', JP: 'Tokio', GB: 'Londres',
  BR: 'Río de Janeiro', MC: 'Montecarlo', ES: 'Madrid', MX: 'Ciudad de México', CN: 'Shanghái',
  AU: 'Sídney', IN: 'Agra', KR: 'Seúl', DE: 'Berlín', RU: 'Moscú', AR: 'Buenos Aires', CO: 'Bogotá',
  PE: 'Lima', CA: 'Toronto', SA: 'Riad', QA: 'Doha', SG: 'Singapur', TH: 'Bangkok', TR: 'Estambul',
  GR: 'Atenas', CH: 'Zúrich', MV: 'Malé', ZA: 'Ciudad del Cabo', MA: 'Marrakech', NL: 'Ámsterdam',
  PT: 'Lisboa', CL: 'Santiago', VE: 'Caracas', CU: 'La Habana', DO: 'Punta Cana', PA: 'Ciudad de Panamá',
  NZ: 'Auckland', NO: 'Oslo', SE: 'Estocolmo', AT: 'Viena', KE: 'Nairobi', NG: 'Lagos', ID: 'Bali',
  MY: 'Kuala Lumpur', PH: 'Manila', VN: 'Ciudad Ho Chi Minh', IL: 'Tel Aviv', BS: 'Nasáu',
};

// Monumentos de algunos países (se modelan en models.js, a escala real).
export const LANDMARK = {
  AE: 'burj', FR: 'eiffel', EG: 'pyramids', IT: 'colosseum', GB: 'bigben', JP: 'tokyotower',
  BR: 'cristo', AU: 'opera', IN: 'tajmahal', US: 'liberty', CN: 'pearl', MY: 'twins', SA: 'clock',
};

export const COAST = new Set('AE MC BR AU MV BS US JP CN SG QA DO JM BB CU NZ PT GR ES IT TR ZA HK SC MU FJ TO WS PW KI MH TV NR VU SB FM CV ST KM BH KW OM LB IL CY MT HR ME AL PA CR PH ID MY TH VN KR TW LK BD NO SE DK FI IS IE GB NL BE FR NG GH SN KE TZ MZ AO GA PE CL UY AR VE CO EC MX CA'.split(' '));
export const MOUNTAIN = new Set('CH AT NP BT NO PE BO CL KG TJ AF AD LI IS NZ GE AM LS'.split(' '));

// Lujo relativo: multiplica precios de casas y cuánto rascacielos hay.
const LUX = { AE: 1.6, MC: 2.2, CH: 1.5, US: 1.5, GB: 1.4, SG: 1.5, QA: 1.4, FR: 1.3, JP: 1.3, HK: 1.6, SA: 1.2, CN: 1.2, LI: 1.5, LU: 1.4 };
const TALL = { AE: 2.2, US: 1.8, CN: 1.8, QA: 1.6, SG: 1.6, JP: 1.4, KR: 1.4, MY: 1.4, SA: 1.4, MC: 0.6, FR: 0.5, IT: 0.45, VA: 0.3, EG: 0.6 };

export const REGION_STYLE = {
  europe:       { ground: 0x6f8a4e, wall: [0xe8dcc4, 0xd9c7a7, 0xcfb18c, 0xbfc5c9, 0xe9e2d6, 0xb98b6c], h: [12, 34], tall: 0.08, sky: 0x8fbde6 },
  middleeast:   { ground: 0xd8bf8e, wall: [0xe9dcc1, 0xd7c29b, 0xf1ebe0, 0x9fb7c9, 0x7fa1b8], h: [15, 90], tall: 0.25, sky: 0x9cc6ea },
  asia:         { ground: 0x5f8a4a, wall: [0xc7ccd2, 0x9aa7b3, 0xe2e2dc, 0x6c7f93, 0xd8cbb7], h: [15, 110], tall: 0.25, sky: 0x9ac0e0 },
  northamerica: { ground: 0x5d7f45, wall: [0x8d9aa6, 0x5f7286, 0xb9b2a6, 0xa45c45, 0x3f5468], h: [20, 140], tall: 0.3, sky: 0x8bb9e3 },
  latam:        { ground: 0x5a8a3d, wall: [0xf2e3c2, 0xe7a96b, 0xf0d26a, 0x9fd3c7, 0xe58e7a, 0xffffff], h: [8, 45], tall: 0.1, sky: 0x86c0ee },
  africa:       { ground: 0xb79a64, wall: [0xd9b68a, 0xc98f62, 0xeadcc1, 0xb4a28c, 0xf3efe6], h: [6, 35], tall: 0.08, sky: 0x95c4ea },
  oceania:      { ground: 0x5f9a4a, wall: [0xf2efe7, 0xc9d6df, 0x9fb5c4, 0xe9d8b8], h: [8, 70], tall: 0.15, sky: 0x86c3f0 },
};

export const COUNTRIES = [];
for (const [region, list] of Object.entries(RAW)) {
  for (const item of list.split(',')) {
    const [code, name] = item.split(':');
    COUNTRIES.push({
      code, name, region,
      city: CITY[code] || 'Capital de ' + name,
      lux: LUX[code] || 1,
      tall: TALL[code] || 1,
      flag: String.fromCodePoint(...[...code].map((c) => 0x1f1e6 + c.charCodeAt(0) - 65)),
    });
  }
}
COUNTRIES.sort((a, b) => a.name.localeCompare(b.name, 'es'));
export const byCode = (c) => COUNTRIES.find((x) => x.code === c);

// top = velocidad máxima (km/h), acc = aceleración (m/s²)
export const VEHICLES = [
  { id: 'rosso', name: 'Rossa Veloce V12', kind: 'super', color: 0xc40000, price: 420000, top: 330, acc: 11, desc: 'Superdeportivo italiano V12 de 800 CV' },
  { id: 'toro', name: 'Toro Furioso SVJ', kind: 'super', color: 0x9bd000, price: 520000, top: 350, acc: 12, desc: 'Toro bravo, puertas de tijera' },
  { id: 'freccia', name: 'Freccia Argento GT', kind: 'super', color: 0xc0c6cc, price: 260000, top: 315, acc: 10, desc: 'Gran turismo alemán plateado' },
  { id: 'azzurro', name: 'Rossa Spider Azzurro', kind: 'super', color: 0x1f5fd6, price: 610000, top: 340, acc: 11.5, desc: 'Descapotable de edición limitada' },
  { id: 'hyper', name: 'Hiper Chiron-X 1600', kind: 'hyper', color: 0x0a2a6a, price: 3200000, top: 420, acc: 15, desc: 'Hiperdeportivo W16, 1600 CV' },
  { id: 'gold', name: 'Hiper Dorado Edición Jeque', kind: 'hyper', color: 0xd4af37, price: 9000000, top: 410, acc: 15, desc: 'Bañado en oro de 24 quilates' },
  { id: 'suv', name: 'Reina Cullinan', kind: 'suv', color: 0x111111, price: 410000, top: 250, acc: 7, desc: 'SUV de ultralujo británico' },
  { id: 'g66', name: 'Gelände 6x6', kind: 'suv', color: 0x3a3a34, price: 950000, top: 200, acc: 6, desc: 'Todoterreno de seis ruedas' },
  { id: 'moto1', name: 'Veloce Moto 1100 R', kind: 'moto', color: 0xcc0000, price: 45000, top: 299, acc: 13, desc: 'Superbike italiana' },
  { id: 'moto2', name: 'Kurogane H2R', kind: 'moto', color: 0x1a8a2a, price: 56000, top: 400, acc: 16, desc: 'Moto japonesa sobrealimentada' },
  { id: 'chopper', name: 'Águila Chopper Custom', kind: 'moto', color: 0x222222, price: 38000, top: 180, acc: 8, desc: 'Chopper americana cromada' },
  { id: 'f1a', name: 'Fórmula 1 — Escudería Rossa', kind: 'f1', color: 0xd00000, price: 15000000, top: 350, acc: 19, desc: 'Monoplaza de carreras, híbrido V6' },
  { id: 'f1b', name: 'Fórmula 1 — Flecha de Plata', kind: 'f1', color: 0x9aa3aa, price: 14000000, top: 350, acc: 19, desc: 'Monoplaza campeón del mundo' },
  { id: 'f1c', name: 'Fórmula 1 — Toro Azul', kind: 'f1', color: 0x14206a, price: 13500000, top: 345, acc: 18.5, desc: 'Monoplaza azul con alerón DRS' },
  { id: 'f1d', name: 'Fórmula 1 — Papaya Racing', kind: 'f1', color: 0xff8000, price: 12500000, top: 345, acc: 18.5, desc: 'Monoplaza naranja papaya' },
];

export const OUTFITS = [
  { id: 'basic', name: 'Ropa básica', price: 0, shirt: 0x3d6fb3, pants: 0x2b2f3a, shoes: 0x222222 },
  { id: 'suit', name: 'Traje italiano a medida', price: 28000, shirt: 0x15171c, pants: 0x15171c, shoes: 0x0b0b0b, tie: 0x8a0f1f },
  { id: 'white', name: 'Traje de lino blanco', price: 19000, shirt: 0xf3f0e8, pants: 0xf3f0e8, shoes: 0x8a5a2b },
  { id: 'track', name: 'Chándal de diseñador', price: 4500, shirt: 0x111111, pants: 0x111111, shoes: 0xffffff, stripe: 0xd4af37 },
  { id: 'gold', name: 'Camisa de seda dorada', price: 12000, shirt: 0xd4af37, pants: 0x1a1a1a, shoes: 0x1a1a1a },
  { id: 'pink', name: 'Traje rosa de pasarela', price: 34000, shirt: 0xe58fb5, pants: 0xe58fb5, shoes: 0xffffff },
  { id: 'gala', name: 'Vestido de gala rojo', price: 65000, shirt: 0xb0001e, pants: 0xb0001e, shoes: 0xb0001e, dress: true },
  { id: 'galab', name: 'Vestido de noche negro', price: 52000, shirt: 0x0d0d10, pants: 0x0d0d10, shoes: 0x0d0d10, dress: true },
  { id: 'racing', name: 'Mono de piloto de F1', price: 9000, shirt: 0xd00000, pants: 0xd00000, shoes: 0x111111, stripe: 0xffffff },
  { id: 'fur', name: 'Abrigo de piel sintética', price: 48000, shirt: 0xe8dccb, pants: 0x222222, shoes: 0x222222 },
];

export const ACCESSORIES = [
  { id: 'glasses', name: 'Gafas de sol de diseñador', price: 1200 },
  { id: 'chain', name: 'Cadena de oro macizo', price: 85000 },
  { id: 'watch', name: 'Reloj suizo con diamantes', price: 1500000 },
  { id: 'cap', name: 'Gorra de diseñador', price: 900 },
  { id: 'crown', name: 'Corona de diamantes', price: 25000000 },
  { id: 'bag', name: 'Bolso de piel exótica', price: 300000 },
  { id: 'sneakers', name: 'Zapatillas edición limitada', price: 45000 },
];

export const HAIR = [0x1b1209, 0x3b2414, 0x6b4423, 0xc8a165, 0x0d0d0d, 0x8e8e8e, 0xa0522d];
export const SKIN = [0xf1c9a5, 0xe0ac7e, 0xc68642, 0x8d5524, 0x5c3a1e, 0xffdbac];

export function propertiesFor(country) {
  const c = country.city, m = country.lux;
  const list = [
    { id: country.code + '_apt', name: 'Apartamento de lujo en ' + c, price: Math.round(3.5e6 * m), lot: 0 },
    { id: country.code + '_villa', name: 'Villa con piscina en ' + c, price: Math.round(18e6 * m), lot: 1 },
    { id: country.code + '_mansion', name: 'Mansión de 12 habitaciones', price: Math.round(45e6 * m), lot: 2 },
    { id: country.code + '_palace', name: 'Palacio privado con helipuerto', price: Math.round(120e6 * m), lot: 3 },
  ];
  if (country.code === 'AE') list.unshift({ id: 'AE_burj', name: 'Penthouse en el Burj Khalifa (piso 148)', price: 85000000, burj: true });
  return list;
}

export const ARTISTS = [
  { name: 'Luna Estelar', genre: 'Pop', bpm: 118, key: 0 },
  { name: 'DJ Nova Prime', genre: 'Electrónica', bpm: 128, key: 5 },
  { name: 'Los Reyes del Bass', genre: 'Reguetón', bpm: 96, key: 7 },
  { name: 'MC Diamante', genre: 'Trap', bpm: 140, key: 3 },
  { name: 'Orquesta Imperial', genre: 'Sinfónica', bpm: 90, key: 2 },
];
