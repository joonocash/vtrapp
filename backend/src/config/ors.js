import dotenv from 'dotenv';

dotenv.config();

const apiKey = process.env.ORS_API_KEY;

if (!apiKey) {
  throw new Error(
    'ORS_API_KEY saknas. Sätt den i backend/.env (se .env.production.example) innan servern startar.'
  );
}

export const config = {
  apiKey,
  // api.openrouteservice.org stängdes 28 sep 2026 – ORS ligger nu under api.heigit.org.
  // Går att skriva över via .env om adressen ändras igen.
  routingUrl: process.env.ORS_ROUTING_URL || 'https://api.heigit.org/openrouteservice',
  geocodeUrl: process.env.ORS_GEOCODE_URL || 'https://api.heigit.org/pelias/v1',
  // Sverige och Norden, ISO 3166-1 alpha-2
  nordicCountries: ['SE', 'NO', 'DK', 'FI', 'IS']
};

export default config;
