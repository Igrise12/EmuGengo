// electron-builder hook: false = node_modules is handled outside the builder, so none is copied into the package.
// The renderer is bundled by Vite and the shell imports only electron and Node built-ins at run time.
module.exports = () => false;
