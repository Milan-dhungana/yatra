# Yatra Nepal

A browser based, real geography ride prototype for Pokhara and Kathmandu Valley, Nepal. Kathmandu, Patan and Bhaktapur use a bundled OpenStreetMap based building and road extract rendered as a playable 3D world. Pokhara uses live OpenStreetMap based streets, buildings and terrain. Curated local landmarks and a CC0 motorcycle model are included.

## Run the frontend

```sh
cd frontend
npm install
cp .env.example .env.local # optional; add a browser-restricted Mapbox public token
npm run dev
```

Without a token, Pokhara uses Maptoolkit's community 3D street style and OSRM's public demo router. These are suitable for local development and low-volume demos, not guaranteed production infrastructure. Check their current terms and eligibility before public/commercial launch. To use Mapbox, provide a public token with the required map and Directions API scopes. Browser tokens are visible to visitors; restrict allowed URLs and scopes in the Mapbox account.

## Run the API

```sh
cd backend
python -m venv .venv
. .venv/bin/activate
pip install -r requirements.txt
python manage.py migrate
python manage.py runserver
```

The API is available at `http://127.0.0.1:8000/api/v1/`. Set `DJANGO_SECRET_KEY`, `DJANGO_DEBUG`, `DJANGO_ALLOWED_HOSTS`, and `DATABASE_URL` in the environment for non-local use. Never use development defaults in production.

## Controls

- `W` / `↑`: throttle
- `A` / `←`, `D` / `→`: steer the motorcycle
- `S` / `↓`: slow down, then reverse
- `Shift`: boost
- `Space`: brake
- `F` + throttle: wheelie
- `C` or `V`: switch map camera
- `Esc`: pause
- Mobile: on-screen controls

## Current scope

Cities and landmark coordinates are in `frontend/src/game/locations.ts`. Kathmandu Valley currently includes Kathmandu Durbar Square, Swayambhunath, Boudhanath, Pashupatinath, Patan Durbar Square, Bhaktapur Durbar Square and Dharahara. Tal Barahi is marked as boat-access only. The model and map/provider credits are listed in `assets/ATTRIBUTION.md`. Kathmandu uses streamed OSM buildings and streets with footprint collision, local traffic, pedestrians and wildlife. The ride controller is arcade-style; traffic and wildlife are lightweight procedural simulations rather than a full traffic or animal simulation. The OSRM public demo and Maptoolkit community map have usage limits and no production uptime commitment. Use a contracted routing/tile provider for a public production launch.
