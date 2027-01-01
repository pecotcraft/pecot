export default function profiles() {
  return {
    eval: {
      paths: [`${import.meta.dirname}/*.feature`],
      tags: '@eval',
      import: [`${import.meta.dirname}/steps.mjs`],
      format: ['progress'],
    },
  }
}
