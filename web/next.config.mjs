// "standalone" builds a self-contained server, so the Pi only runs it and never installs or builds.
export default {
  output: "standalone",
  images: { unoptimized: true }, // no image library with Windows binaries in the bundle that goes to the Pi
};
