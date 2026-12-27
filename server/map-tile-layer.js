// Inserted after Leaflet in the hosted map only. Downloaded maps run independently.
L.TileLayer.addInitHook(function () {
  if (this._url !== 'https://tile.openstreetmap.org/{z}/{x}/{y}.png' || parent === window) return
  this.createTile = function (coords, done) {
    const img = document.createElement('img')
    img.alt = ''
    const channel = new MessageChannel()
    channel.port1.onmessage = ({ data }) => {
      channel.port1.close()
      if (!(data instanceof Blob)) {
        done(new Error('Tile request failed'), img)
        return
      }
      const url = URL.createObjectURL(data)
      img.onload = img.onerror = (event) => {
        URL.revokeObjectURL(url)
        done(event.type === 'load' ? null : new Error('Tile could not be displayed'), img)
      }
      img.src = url
    }
    parent.postMessage(
      { type: 'journal-osm-tile', z: coords.z, x: coords.x, y: coords.y },
      location.origin,
      [channel.port2],
    )
    return img
  }
})
