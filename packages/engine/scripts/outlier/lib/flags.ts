// The main colors of each national flag, keyed by the countries bank's labels.
// Hand-made: small emblem details are left out. R red, W white, B blue (any
// shade), G green, Y yellow or gold, K black, O orange.
const CODES: Record<string, string> = {
  R: "red",
  W: "white",
  B: "blue",
  G: "green",
  Y: "yellow",
  K: "black",
  O: "orange",
};

const FLAGS = `
Afghanistan WK|Albania RK|Algeria GWR|Andorra BYR|Angola RKY|Antigua and Barbuda RKBWY|Argentina BWY|Armenia RBO
Australia BWR|Austria RW|Azerbaijan BRGW|Bahrain RW|Bangladesh GR|Barbados BYK|Belarus RGW|Belgium KYR
Belize BRW|Benin GYR|Bhutan YOW|Bolivia RYG|Bosnia and Herzegovina BYW|Botswana BKW|Brazil GYBW|Brunei YWKR
Bulgaria WGR|Burkina Faso RGY|Burundi RGW|Cambodia BRW|Cameroon GRY|Canada RW|Cape Verde BWRY
Central African Republic BWGYR|Chad BYR|Chile RWB|China RY|Colombia YBR|Comoros YWRBG|Costa Rica BWR|Croatia RWB
Cuba BWR|Cyprus WOG|Czech Republic WRB|Democratic Republic of the Congo BRY|Denmark RW|Djibouti BGWR
Dominica GYKWR|Dominican Republic BRW|Ecuador YBR|Egypt RWK|El Salvador BW|Equatorial Guinea GWRB|Eritrea GBRY
Estonia BKW|Eswatini BYR|Ethiopia GYRB|Federated States of Micronesia BW|Fiji BWR|Finland WB|France BWR
Gabon GYB|Georgia WR|Germany KRY|Ghana RYGK|Greece BW|Grenada RYG|Guatemala BW|Guinea RYG|Guinea-Bissau RYGK
Guyana GYRKW|Haiti BR|Honduras BW|Hungary RWG|Iceland BWR|India OWGB|Indonesia RW|Iran GWR|Iraq RWKG
Ireland GWO|Israel WB|Italy GWR|Ivory Coast OWG|Jamaica GYK|Japan WR|Jordan KWGR|Kazakhstan BY|Kenya KRGW
Kiribati RBWY|Kosovo BYW|Kuwait GWRK|Kyrgyzstan RY|Laos RBW|Latvia RW|Lebanon RWG|Lesotho BWGK|Liberia RWB
Libya RKGW|Liechtenstein BRY|Lithuania YGR|Luxembourg RWB|Madagascar WRG|Malawi KRG|Malaysia RWBY|Maldives RGW
Mali GYR|Malta WR|Marshall Islands BOW|Mauritania GYR|Mauritius RBYG|Mexico GWR|Moldova BYR|Monaco RW|Mongolia RBY
Montenegro RY|Morocco RG|Mozambique GKYRW|Myanmar YGRW|Namibia BRGWY|Nauru BYW|Nepal RBW|Netherlands RWB
New Zealand BRW|Nicaragua BW|Niger OWG|Nigeria GW|North Korea BRW|North Macedonia RY|Norway RWB|Oman RWG
Pakistan GW|Palau BY|Palestine KWGR|Panama RWB|Papua New Guinea RKYW|Paraguay RWB|Peru RW|Philippines BRWY
Poland WR|Portugal GRY|Qatar RW|Republic of the Congo GYR|Romania BYR|Russia WBR|Rwanda BYG
Saint Kitts and Nevis GRKYW|Saint Lucia BYKW|Saint Vincent and the Grenadines BYG|Samoa RBW|San Marino WB
Saudi Arabia GW|Senegal GYR|Serbia RBW|Seychelles BYRWG|Sierra Leone GWB|Singapore RW|Slovakia WBR|Slovenia WBR
Solomon Islands BGYW|Somalia BW|South Africa RBGKYW|South Korea WRBK|South Sudan KRGBYW|Spain RY|Sri Lanka RYGO
Sudan RWKG|Suriname GWRY|Sweden BY|Switzerland RW|Syria GWKR|São Tomé and Príncipe GYRK|Taiwan RBW|Tajikistan RWGY
Tanzania GYKB|Thailand RWB|The Bahamas BYK|The Gambia RBGW|Timor-Leste RYKW|Togo GYRW|Tonga RW
Trinidad and Tobago RWK|Tunisia RW|Turkey RW|Turkmenistan GRW|Tuvalu BWRY|Uganda KYRW|Ukraine BY
United Arab Emirates RGWK|United Kingdom RWB|United States RWB|Uruguay WBY|Uzbekistan BWGR|Vanuatu RGKY
Vatican City YW|Venezuela YBRW|Vietnam RY|Yemen RWK|Zambia GRKO|Zimbabwe GYRKW
`;

/** Flag colors by country label. */
export const FLAG_COLORS: Record<string, string[]> = Object.fromEntries(
  FLAGS.split(/[|\n]/)
    .filter(Boolean)
    .map((entry) => {
      const at = entry.lastIndexOf(" ");
      return [entry.slice(0, at), [...entry.slice(at + 1)].map((c) => CODES[c])];
    }),
);
