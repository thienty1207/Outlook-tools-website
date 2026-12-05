/**
 * Synthetic TEST-08 booking-shaped inputs. These exercise BRT's labelled line
 * format only; they are not Reservation compatibility evidence or production
 * sample data. Do not copy real guest or property information into this file.
 */
type BookingSample = {
  bookingCode: string;
  guestName: string;
  locale: "en" | "vi";
  nights: number;
  roomCode: string;
  roomCount: number | null;
  roomRateVnd: string;
  totalAmountManual: string;
  serviceCodes: string[];
  line: string;
};

const labelledLine = (...fields: string[]) => fields.join(" | ");

export const syntheticBookingRooms: Array<{ code: string; aliases: string[] }> = [
  { code: "TEST-ROOM-DELUXE", aliases: ["TEST Deluxe Room"] },
  { code: "TEST-ROOM-VILLA", aliases: ["TEST Villa Room"] },
];

export const syntheticBookingServices: Array<{ code: string; aliases: string[] }> = [
  { code: "TEST-SVC-BREAKFAST", aliases: ["TEST Breakfast"] },
  { code: "TEST-SVC-TRANSFER", aliases: ["TEST Transfer"] },
  { code: "TEST-SVC-EXTRA-BED", aliases: ["TEST Extra Bed"] },
];

export const syntheticBookingSamples: BookingSample[] = [
  {
    bookingCode: "TEST-BOOKING-001", guestName: "TEST GUEST 001", locale: "en", nights: 3,
    roomCode: "TEST-ROOM-DELUXE", roomCount: 2, roomRateVnd: "1111111", totalAmountManual: "3000001", serviceCodes: ["TEST-SVC-BREAKFAST"],
    line: labelledLine(
      "Booking code: TEST-BOOKING-001", "Guest name: TEST GUEST 001", "Adults: 2", "Children under 12: 0",
      "Check-in: 02nd Feb 2030", "Check-out: 05th Feb 2030", "Nights: 3", "Room type: 2 x TEST-ROOM-DELUXE",
      "Room rate: 1,111,111 VND/room/night", "Services: TEST-SVC-BREAKFAST x2", "Total: 3,000,001 VND",
    ),
  },
  {
    bookingCode: "TEST-BOOKING-002", guestName: "TEST GUEST 002", locale: "vi", nights: 2,
    roomCode: "TEST-ROOM-VILLA", roomCount: null, roomRateVnd: "2222222", totalAmountManual: "4000002", serviceCodes: ["TEST-SVC-EXTRA-BED"],
    line: labelledLine(
      "Mã booking: TEST-BOOKING-002", "Tên khách: TEST GUEST 002", "Người lớn: 2", "Trẻ dưới 12 tuổi: 1",
      "Ngày check-in: 10/03/2030", "Ngày check-out: 12/03/2030", "Số đêm: 2", "Loại phòng: TEST-ROOM-VILLA",
      "Giá phòng: 2,222,222 VND/room/night", "Dịch vụ: TEST-SVC-EXTRA-BED x1", "Tổng: 4,000,002 VND",
    ),
  },
  {
    bookingCode: "TEST-BOOKING-003", guestName: "TEST GUEST 003", locale: "en", nights: 1,
    roomCode: "TEST-ROOM-DELUXE", roomCount: null, roomRateVnd: "3333333", totalAmountManual: "5000003", serviceCodes: ["TEST-SVC-TRANSFER"],
    line: labelledLine(
      "Booking code: TEST-BOOKING-003", "Guest name: TEST GUEST 003", "Adults: 1", "Children under 12: 0",
      "Check-in: 17th Apr 2030", "Check-out: 18th Apr 2030", "Nights: 1", "Room type: TEST-ROOM-DELUXE",
      "Room rate: 3,333,333 VND/room/night", "Services: TEST-SVC-TRANSFER x1", "Total: 5,000,003 VND",
    ),
  },
  {
    bookingCode: "TEST-BOOKING-004", guestName: "TEST GUEST 004", locale: "vi", nights: 4,
    roomCode: "TEST-ROOM-VILLA", roomCount: 2, roomRateVnd: "4444444", totalAmountManual: "6000004", serviceCodes: ["TEST-SVC-BREAKFAST", "TEST-SVC-TRANSFER"],
    line: labelledLine(
      "Mã booking: TEST-BOOKING-004", "Tên khách: TEST GUEST 004", "Số người lớn: 3", "Số trẻ em dưới 12 tuổi: 2",
      "Check-in: 05/05/2030", "Check-out: 09/05/2030", "Số đêm: 4", "Loại phòng: 2×TEST-ROOM-VILLA",
      "Giá phòng: 4,444,444 VND/room/night", "Dịch vụ: TEST-SVC-BREAKFAST x5, TEST-SVC-TRANSFER x1", "Tổng: 6,000,004 VND",
    ),
  },
  {
    bookingCode: "TEST-BOOKING-005", guestName: "TEST GUEST 005", locale: "en", nights: 5,
    roomCode: "TEST-ROOM-DELUXE", roomCount: 2, roomRateVnd: "5555555", totalAmountManual: "7000005", serviceCodes: ["TEST-SVC-BREAKFAST"],
    line: labelledLine(
      "Booking code: TEST-BOOKING-005", "Guest name: TEST GUEST 005", "Adults: 2", "Children under 12: 2",
      "Arrival date: 10th Jun 2030", "Departure date: 15th Jun 2030", "Room nights: 5", "Room type: 2×TEST-ROOM-DELUXE",
      "Room rate: 5,555,555 VND/room/night", "Extras: TEST-SVC-BREAKFAST x4", "Total: 7,000,005 VND",
    ),
  },
  {
    bookingCode: "TEST-BOOKING-006", guestName: "TEST GUEST 006", locale: "vi", nights: 3,
    roomCode: "TEST-ROOM-VILLA", roomCount: 1, roomRateVnd: "6666666", totalAmountManual: "8000006", serviceCodes: ["TEST-SVC-EXTRA-BED"],
    line: labelledLine(
      "Mã bk: TEST-BOOKING-006", "Tên khách: TEST GUEST 006", "Người lớn: 1", "Trẻ dưới 12 tuổi: 1",
      "Check-in: 01/07/2030", "Check-out: 04/07/2030", "Số đêm: 3", "Loại phòng: 1 x TEST-ROOM-VILLA",
      "Giá phòng: 6,666,666 VND/room/night", "Phụ thu: TEST-SVC-EXTRA-BED x1", "Tổng: 8,000,006 VND",
    ),
  },
  {
    bookingCode: "TEST-BOOKING-007", guestName: "TEST GUEST 007", locale: "en", nights: 1,
    roomCode: "TEST-ROOM-DELUXE", roomCount: 2, roomRateVnd: "7777777", totalAmountManual: "9000007", serviceCodes: ["TEST-SVC-BREAKFAST", "TEST-SVC-TRANSFER"],
    line: labelledLine(
      "Booking code: TEST-BOOKING-007", "Guest name: TEST GUEST 007", "Adults: 4", "Children under 12: 0",
      "Check-in: 12th Aug 2030", "Check-out: 13th Aug 2030", "Nights: 1", "Room type: 2 x TEST-ROOM-DELUXE",
      "Room rate: 7,777,777 VND/room/night", "Services: TEST-SVC-BREAKFAST x4, TEST-SVC-TRANSFER x2", "Total: 9,000,007 VND",
    ),
  },
  {
    bookingCode: "TEST-BOOKING-008", guestName: "TEST GUEST 008", locale: "vi", nights: 2,
    roomCode: "TEST-ROOM-DELUXE", roomCount: null, roomRateVnd: "8888888", totalAmountManual: "10000008", serviceCodes: ["TEST-SVC-TRANSFER"],
    line: labelledLine(
      "Mã booking: TEST-BOOKING-008", "Tên khách: TEST GUEST 008", "Số người lớn: 2", "Trẻ dưới 12 tuổi: 0",
      "Ngày check-in: 20/09/2030", "Ngày check-out: 22/09/2030", "Số đêm: 2", "Loại phòng: TEST-ROOM-DELUXE",
      "Giá phòng: 8,888,888 VND/room/night", "Dịch vụ: TEST-SVC-TRANSFER x1", "Tổng: 10,000,008 VND",
    ),
  },
  {
    bookingCode: "TEST-BOOKING-009", guestName: "TEST GUEST 009", locale: "en", nights: 6,
    roomCode: "TEST-ROOM-VILLA", roomCount: 1, roomRateVnd: "9999999", totalAmountManual: "11000009", serviceCodes: ["TEST-SVC-EXTRA-BED", "TEST-SVC-BREAKFAST"],
    line: labelledLine(
      "Booking code: TEST-BOOKING-009", "Guest name: TEST GUEST 009", "Adults: 2", "Children under 12: 1",
      "Check-in: 02nd Oct 2030", "Check-out: 08th Oct 2030", "Nights: 6", "Room type: 1×TEST-ROOM-VILLA",
      "Room rate: 9,999,999 VND/room/night", "Services: TEST-SVC-EXTRA-BED x1, TEST-SVC-BREAKFAST x3", "Total: 11,000,009 VND",
    ),
  },
  {
    bookingCode: "TEST-BOOKING-010", guestName: "TEST GUEST 010", locale: "vi", nights: 2,
    roomCode: "TEST-ROOM-DELUXE", roomCount: 2, roomRateVnd: "10101010", totalAmountManual: "12000010", serviceCodes: ["TEST-SVC-BREAKFAST"],
    line: labelledLine(
      "Mã booking: TEST-BOOKING-010", "Tên khách: TEST GUEST 010", "Người lớn: 2", "Trẻ dưới 12 tuổi: 2",
      "Check-in: 03/11/2030", "Check-out: 05/11/2030", "Số đêm: 2", "Loại phòng: 2 x TEST-ROOM-DELUXE",
      "Giá phòng: 10,101,010 VND/room/night", "Phụ thu: TEST-SVC-BREAKFAST x4", "Tổng: 12,000,010 VND",
    ),
  },
];
