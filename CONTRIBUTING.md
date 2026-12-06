# Contributing

Bug reports and pull requests are welcome.

- **Bugs:** include your editor and its version, your OS, the camera profile you picked, and the error text from the panel.
- **Code:** run `npm test` and `npm run build` before opening a pull request. Keep `core/lutrep-core.js` free of dependencies, because every version shares it.
- **New camera profiles:** add them to `tools/gen_profiles.py` and regenerate `core/profiles.js`. The tests check that each profile maps 18% grey correctly.
