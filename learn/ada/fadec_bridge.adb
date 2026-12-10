with Ada.Command_Line;
with Ada.Float_Text_IO;
with Ada.Text_IO;
with Fadec_Controller;

procedure Fadec_Bridge is
   use Ada.Text_IO;
   use Fadec_Controller;
begin
   Select_Lesson (Lesson'Value (Ada.Command_Line.Argument (1)));
   while not End_Of_File loop
      declare
         Line : constant String := Get_Line;
         Cursor : Positive := Line'First;
         function Next return Float is
            Value : Float;
            Last : Positive;
         begin
            Ada.Float_Text_IO.Get (Line (Cursor .. Line'Last), Value, Last);
            Cursor := Last + 1;
            return Value;
         end Next;
         Input : Inputs;
         Command : Outputs;
      begin
         Input.Throttle := Next;
         Input.Fuel_Demand := Next;
         Input.Fuel_Applied := Next;
         Input.N1 := Next;
         Input.N2_A := Next;
         Input.N2_B := Next;
         Input.EGT := Next;
         Input.Dt := Next;
         Input.Time_S := Next;
         Input.Start_S := Next;
         Input.Current_Mode := Fadec_Controller.Mode'Val (Integer (Next));
         Input.N2_A_Valid := Next /= 0.0;
         Input.N2_B_Valid := Next /= 0.0;
         Command := Step (Input);
         Ada.Float_Text_IO.Put (Command.Fuel, Fore => 1, Aft => 8, Exp => 0);
         Put_Line (Integer'Image (Boolean'Pos (Command.Starter)) &
                   Integer'Image (Boolean'Pos (Command.Ignition)));
         Flush;
      end;
   end loop;
end Fadec_Bridge;
