// Opening the call of an event (Meet, Zoom, …: their app if installed, otherwise the browser) and its address in the
// maps (Apple Maps or Google Maps, as chosen in the settings).
import { Linking } from "react-native";
import { model } from "./model";

export async function openJoin(url: string): Promise<void> {
  try {
    await Linking.openURL(url);
  } catch {
    /* not openable (strange link): nothing */
  }
}

export async function openPlace(place: string): Promise<void> {
  const q = encodeURIComponent(place);
  if (model.getSnapshot().settings.mapsApp === "google") {
    // the Google Maps app if it is on the phone, otherwise Google Maps in the browser
    try {
      await Linking.openURL(`comgooglemaps://?q=${q}`);
      return;
    } catch {
      await Linking.openURL(`https://www.google.com/maps/search/?api=1&query=${q}`).catch(() => undefined);
      return;
    }
  }
  await Linking.openURL(`maps://?q=${q}`).catch(() => Linking.openURL(`https://maps.apple.com/?q=${q}`).catch(() => undefined));
}
