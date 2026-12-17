export function defaults(start) {
  function task(title, icon, time, kind = 'daily', every = 1, day = 0, repeat = 30) {
    return { title, icon, time, kind, every, days: [day], nth: 1, start, repeat, notify: true }
  }
  return [
    task('Dişlerini fırçala', 'Dental', '22:30', 'daily', 1, 0, 15),
    task('Duş al', 'Shower', '20:00', 'daily', 2),
    task('Tıraş ol', 'Razor', '20:15', 'daily', 2),
    task('Çamaşır yıka', 'WashMachine', '10:00', 'weekly', 1, 6, 60),
    task('Çarşafları değiştir', 'Bed', '18:00', 'ordinal', 1, 4, 60),
    task('Odanı topla', 'Sofa', '11:00', 'weekly', 1, 6),
    task('Evi süpür', 'VacuumCleaner', '11:00', 'weekly', 1, 5),
    task('Yerleri sil', 'Mop', '12:00', 'ordinal', 1, 5),
    task('Havluları değiştir', 'Towel', '09:45', 'weekly', 1, 6),
    task('Banyoyu temizle', 'Spray', '14:00', 'weekly', 1, 5, 60),
    task('Diş fırçanı değiştir', 'Toothbrush', '10:30', 'ordinal', 3, 6, 60),
  ]
}
