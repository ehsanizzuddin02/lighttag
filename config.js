// Light Tag settings.
window.LT_CONFIG = {
  // Google Apps Script "Web app URL" (ends with /exec)
  sheetUrl: "https://script.google.com/macros/s/AKfycbw7EsHmkef6rZqTUb9Wo11OSJ_bJP4TH7LdaXx7faM72lYyN9JeQCpmSKEU_6KwvBbe4g/exec",

  // Metered TURN relay: lets friends on different networks (mobile data, other Wi-Fi) play together
  turn: {
    urls: [
      "turn:asia.relay.metered.ca:80",
      "turn:asia.relay.metered.ca:80?transport=tcp",
      "turn:asia.relay.metered.ca:443",
      "turns:asia.relay.metered.ca:443?transport=tcp"
    ],
    username: "e2e3b02ab30dd1e6c1325497",
    credential: "Ac3ICqW00bPXugPr"
  }
};
