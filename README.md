# Niro Health

A phone-friendly health tracker for a 2020 Kia Niro Hybrid. It reads the car through an OBDLink CX adapter and keeps all data in the browser.

## Try it on this PC
From this folder run `npm start`, then open http://localhost:8137 and choose "Try it with a pretend car".

## Use it with the car (iPhone)
1. Host this folder on any static HTTPS site. Web Bluetooth does not work over plain http.
2. Open that address in the Bluefy browser. Safari and Chrome on iPhone have no Web Bluetooth.
3. Plug in the OBDLink CX, park, put the car in READY, then tap Connect and Run health check.
4. If something reads "Unknown", use Service > Save adapter log. That log shows what the car answered.

Unplug the adapter when you are not using it, so it cannot drain the 12 V battery.

## What is proven and what is not
- Tested: decoding against recordings from 2016-2019 Niro hybrids, plus every screen with a simulated car.
- The Everything tab knows 300 requests. The generic decoder matched all 43,248 values checked in OBDb's Niro and Ioniq Hybrid recordings, many of them from other model years or the electric Niro. Readings marked "unproven" were not seen answering on a 2020 Niro or an Ioniq Hybrid.
- Not tested: a real CX adapter, Bluefy, a 2020 Niro Hybrid, and a real OBD Fusion CSV export.
- The app sends only read requests. The one exception is Clear codes, which asks first.
- The hybrid gives no usable battery "state of health" percentage, so the app tracks cell imbalance instead.
- Warning limits and service intervals are rules of thumb. The owner's manual wins.

`npm test` runs the tests.

## Credit
`js/signals.js` and the recordings in `test/` are adapted from [OBDb](https://github.com/OBDb) (Kia-Niro, Hyundai-IONIQ-Hybrid), CC BY-SA 4.0, and stay under that licence. OBDb asks anyone launching a product with its data to email obdb@clutch.engineering first.
