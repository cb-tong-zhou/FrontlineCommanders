// Rebel faction names that fit where each AI movement rises: the country (real region) and its
// nearest city decide the cultural sphere, and the sphere decides how a real movement there would name itself.
const SPHERE_OF = {};
const put = (sphere, list) => { for (const n of list) SPHERE_OF[n] = sphere; };
put('hispanic', ['Mexico', 'Guatemala', 'Honduras', 'El Salvador', 'Nicaragua', 'Costa Rica', 'Panama', 'Cuba', 'Dominican Rep.', 'Colombia', 'Venezuela', 'Ecuador', 'Peru', 'Bolivia', 'Chile', 'Argentina', 'Uruguay', 'Paraguay', 'Spain', 'Puerto Rico', 'Eq. Guinea']);
put('lusophone', ['Brazil', 'Portugal', 'Angola', 'Mozambique', 'Guinea-Bissau', 'Timor-Leste']);
put('francophone', ['France', 'Senegal', 'Mali', 'Niger', 'Burkina Faso', "Côte d'Ivoire", 'Guinea', 'Benin', 'Togo', 'Cameroon', 'Chad', 'Central African Rep.', 'Gabon', 'Congo', 'Dem. Rep. Congo', 'Madagascar', 'Haiti', 'Belgium', 'Luxembourg', 'Mauritania', 'Burundi', 'Rwanda', 'Djibouti', 'New Caledonia', 'Fr. S. Antarctic Lands']);
put('arab', ['Morocco', 'Algeria', 'Tunisia', 'Libya', 'Egypt', 'Sudan', 'Saudi Arabia', 'Yemen', 'Oman', 'United Arab Emirates', 'Qatar', 'Kuwait', 'Iraq', 'Syria', 'Jordan', 'Lebanon', 'Palestine', 'W. Sahara', 'Somalia', 'Somaliland']);
put('persian', ['Iran', 'Afghanistan', 'Tajikistan']);
put('turkic', ['Turkey', 'Azerbaijan', 'Turkmenistan', 'Uzbekistan', 'Kazakhstan', 'Kyrgyzstan', 'N. Cyprus', 'Cyprus']);
put('slavic', ['Russia', 'Ukraine', 'Belarus', 'Poland', 'Czechia', 'Slovakia', 'Serbia', 'Croatia', 'Bosnia and Herz.', 'Montenegro', 'Macedonia', 'North Macedonia', 'Bulgaria', 'Slovenia', 'Kosovo', 'Moldova']);
put('baltic_nordic', ['Sweden', 'Norway', 'Finland', 'Denmark', 'Iceland', 'Estonia', 'Latvia', 'Lithuania', 'Greenland']);
put('germanic', ['Germany', 'Austria', 'Switzerland', 'Netherlands']);
put('anglo', ['United States of America', 'Canada', 'United Kingdom', 'Ireland', 'Australia', 'New Zealand', 'Isle of Man', 'Falkland Is.', 'Bahamas', 'Jamaica', 'Trinidad and Tobago', 'Belize', 'Guyana']);
put('south_european', ['Italy', 'Greece', 'Albania', 'Romania', 'Hungary', 'Malta']);
put('chinese', ['China', 'Taiwan', 'Mongolia']);
put('japanese', ['Japan']);
put('korean', ['South Korea', 'North Korea']);
put('south_asian', ['India', 'Pakistan', 'Bangladesh', 'Nepal', 'Sri Lanka', 'Bhutan']);
put('southeast_asian', ['Vietnam', 'Laos', 'Cambodia', 'Thailand', 'Myanmar', 'Malaysia', 'Indonesia', 'Philippines', 'Brunei', 'Singapore', 'Papua New Guinea', 'Solomon Is.', 'Fiji', 'Vanuatu']);
put('east_african', ['Ethiopia', 'Eritrea', 'Kenya', 'Uganda', 'Tanzania', 'S. Sudan', 'Malawi', 'Zambia', 'Zimbabwe']);
put('southern_african', ['South Africa', 'Namibia', 'Botswana', 'Lesotho', 'eSwatini']);
put('west_african', ['Nigeria', 'Ghana', 'Liberia', 'Sierra Leone', 'Gambia']);
put('caucasus', ['Georgia', 'Armenia']);
put('israeli', ['Israel']);

// templates: {C} country, {A} country adjective-ish (country name used attributively), {T} nearest city
const T = {
  anglo: ['Provisional Government of {C}', '{C} Freedom Coalition', 'Continental Congress of {C}', '{T} Citizens\' Assembly', 'Free {C} Movement', '{C} Democratic Union'],
  hispanic: ['Frente de Liberación Nacional de {L}', 'Junta Patriótica de {L}', 'Movimiento Revolucionario de {T}', 'Frente Amplio por la Libertad ({L})', 'Ejército Popular de {L}', 'Unión Cívica de {L}'],
  lusophone: ['Frente de Libertação de {L}', 'Movimento Popular de Libertação de {L}', 'Junta Revolucionária de {T}', 'União Nacional pela Liberdade ({L})'],
  francophone: ['Front de Libération Nationale ({L})', 'Conseil National de la Résistance ({L})', 'Mouvement Patriotique de {T}', 'Rassemblement pour la Liberté ({L})', 'Union Démocratique ({L})'],
  arab: ['National Salvation Council of {C}', '{C} Liberation Front', 'Free Officers of {T}', 'Popular Front for a Free {C}', 'Revolutionary Command Council of {C}'],
  persian: ['National Resistance Council of {C}', '{C} Freedom Front', 'Popular Mujahedin of {T}', 'Constitutional Movement of {C}'],
  turkic: ['{C} National Liberation Front', 'Free {C} Congress', '{T} People\'s Assembly', 'Democratic Union of {C}'],
  slavic: ['{C} National Salvation Committee', 'Free {C} Council', '{T} Workers\' Soviet', 'Provisional Government of {C}', '{C} Home Army', 'Union for a Free {C}'],
  baltic_nordic: ['{C} Resistance Council', 'Free {C} Front', '{T} Home Guard', 'National Coalition of {C}'],
  germanic: ['Freiheitsbund {L}', 'Demokratische Front {L}', 'Provisorischer Rat von {T}', '{C} Freedom League'],
  south_european: ['{C} National Liberation Committee', 'Free {C} Partisans', '{T} Popular Front', 'Democratic Alliance of {C}'],
  chinese: ['{C} Provisional Revolutionary Committee', 'Free {C} Alliance', '{T} Citizens\' Congress', 'Democratic Front of {C}'],
  japanese: ['Provisional Government of {C}', '{T} Restoration League', 'Free {C} Movement'],
  korean: ['Provisional Government of {C}', '{C} Independence League', '{T} Democratic Front'],
  south_asian: ['{C} National Congress', 'Free {C} Front', '{T} Swaraj Council', 'United Liberation Front of {C}', 'People\'s Assembly of {C}'],
  southeast_asian: ['{C} National Liberation Front', 'Free {C} Movement', '{T} People\'s Congress', 'Patriotic Front of {C}'],
  east_african: ['{C} People\'s Liberation Movement', '{C} National Resistance Army', 'Free {C} Council', '{T} Democratic Front'],
  southern_african: ['{C} National Congress', '{C} People\'s Front', '{T} Civic Movement', 'United Democratic Front of {C}'],
  west_african: ['{C} National Liberation Council', 'Patriotic Front of {C}', '{T} People\'s Movement', 'Free {C} Congress'],
  caucasus: ['{C} National Movement', 'Free {C} Council', '{T} Resistance'],
  israeli: ['Provisional Council of {C}', 'Free {C} Movement'],
  default: ['{C} National Liberation Front', 'Provisional Government of {C}', 'Free {C} Movement', '{T} Revolutionary Council', '{C} Democratic Union', 'People\'s Congress of {C}', 'Coalition for a Free {C}'],
};

const LOCAL = { 'Brazil': 'Brasil', 'Mozambique': 'Moçambique', 'Mexico': 'México', 'Peru': 'Perú', 'Spain': 'España', 'Panama': 'Panamá', 'Dominican Rep.': 'República Dominicana', 'Eq. Guinea': 'Guinea Ecuatorial',
  'Cameroon': 'Cameroun', 'Chad': 'Tchad', 'Senegal': 'Sénégal', 'Guinea': 'Guinée', 'Mauritania': 'Mauritanie', 'Belgium': 'Belgique', 'Central African Rep.': 'Centrafrique', 'Dem. Rep. Congo': 'Congo-Kinshasa', 'Congo': 'Congo-Brazzaville', 'Haiti': 'Haïti', 'Benin': 'Bénin',
  'Germany': 'Deutschland', 'Austria': 'Österreich', 'Switzerland': 'Schweiz', 'Netherlands': 'Nederland', 'Algeria': 'Algérie' };
const SHORT = { 'United States of America': 'America', 'United Kingdom': 'Britain', 'Dem. Rep. Congo': 'Congo', 'Central African Rep.': 'Central Africa', 'Bosnia and Herz.': 'Bosnia', 'Dominican Rep.': 'Dominicana', 'Fr. S. Antarctic Lands': 'Kerguelen', 'S. Sudan': 'South Sudan', 'Solomon Is.': 'the Solomons', 'W. Sahara': 'Sahara', 'N. Cyprus': 'Cyprus', 'Falkland Is.': 'the Falklands', 'Eq. Guinea': 'Guinea Ecuatorial', 'Timor-Leste': 'Timor', 'eSwatini': 'Swaziland' };

// region: country name or '' ; town: nearest real city name or ''; used: Set of names already taken
export function factionName(region, town, rnd, used) {
  const C = SHORT[region] || region || town || 'the Frontier';
  const list = T[SPHERE_OF[region]] || T.default;
  const opts = list.filter(s => town || !s.includes('{T}'));
  for (let k = 0; k < 12; k++) {
    const s = opts[(rnd() * opts.length) | 0].replace('{C}', C).replace('{L}', LOCAL[region] || C).replace('{T}', town || C);
    if (!used.has(s)) return s;
  }
  // a country with many movements: name it after its city
  const alt = `${town || C} ${['Revolutionary Council', 'Liberation Committee', 'Freedom Front', 'Citizens\' Assembly'][(rnd() * 4) | 0]}`;
  return used.has(alt) ? `${alt} (${C})` : alt;
}
