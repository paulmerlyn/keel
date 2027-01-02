# Incident: Real data in local UI review output

- Date: 2027-01-01 (local time)
- System: Local Keel production server and integrated browser inspection output
- Scope: During responsive UI verification, the app was running with its local
  real-data configuration. A browser page inspection returned portfolio details
  in this session's tool output. No values are reproduced here.

## Containment and checks

- Stopped the local production server after detecting the real-data render.
- Did not commit, push, publish, or deploy the work.
- The production build artifact scan had passed before the browser review.
- No code, fixture, prompt, or committed artifact was populated with portfolio
  values.

## Paul's direction

Paul directed that work may continue using demo-safe local review paths only and
that no real dollar values may be sent to a remote server. No further browser
inspection of the real-data configuration will be performed.
