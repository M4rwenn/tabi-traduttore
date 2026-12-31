# Tabi

Traduttore da viaggio per iPhone, pensato per un viaggio in Giappone. Interfaccia in italiano, installabile dalla schermata Home di Safari.

L’app è statica: gira nel browser, senza un server nostro. Foto, voce e testo usano l’API Gemini di Google con la chiave gratuita personale, creata su [Google AI Studio](https://aistudio.google.com/apikey). La chiave resta solo sul telefono.

## Funzioni

- Foto di menu, anche scritti a mano, con trascrizione giapponese accanto all’italiano
- Selezione dei piatti e schermata da mostrare al cameriere
- Conversazione vocale, testo girato verso l’altra persona e lettura in giapponese
- Traduzione di testo con romaji
- Frasario con audio
- Cronologia e preferiti salvati sul telefono
- Frasario e cronologia disponibili offline dopo la prima apertura

## Avvio locale

```bash
npm install
npm run dev
```

## GitHub Pages

Il workflow `.github/workflows/pages.yml` costruisce l’export statico e lo pubblica su GitHub Pages. Non servono secret nel repository: la chiave Gemini la inserisce chi usa l’app.
