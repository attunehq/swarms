#!/usr/bin/env node
// The first file to run, in JavaScript that every version of Node can read, so that an old one
// gets an explanation instead of a crash.
const [major, minor] = process.versions.node.split(".").map(Number);
if (major < 22 || (major === 22 && minor < 15) || (major === 23 && minor < 10)) {
  console.error(`Swarms needs Node 22.15 or newer (on Node 23, 23.10 or newer). You have ${process.versions.node}. Get the latest from https://nodejs.org.`);
  process.exitCode = 1;
} else {
  import("./swarms.js");
}
