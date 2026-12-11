const MAP = new Map();

export const useMultiFrame = () => {
  function setMap(path, comp) {
    MAP.set(path, comp);
  }

  function getMap(path?) {
    if (path) {
      return MAP.get(path);
    }
    return [...MAP.entries()];
  }

  function delMap(path) {
    MAP.delete(path);
  }

  return {
    setMap,
    getMap,
    delMap,
    MAP
  };
};
